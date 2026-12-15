import asyncio
from collections import OrderedDict
from contextlib import asynccontextmanager
import csv
from dataclasses import dataclass, field
import io
import logging
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.datastructures import UploadFile

from .engines import THREADS, benchmark, execute, system_info, write_manifest
from .storage import DATASET_ID, MAX_BATCH, MAX_FILES, ROOT, custom_metadata, datasets, snapshot, store_upload
from .validation import validate

Active = ("queued", "running")
WorkerCount = Literal[1, 2, 4, 8, 16]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dataset: str = Field(pattern=f"^{DATASET_ID}$")
    query: str = Field(min_length=1, max_length=128)

    @field_validator("query")
    @classmethod
    def valid_query(cls, query):
        if not query.strip() or "\0" in query or len(query.encode("utf-8")) > 128:
            raise ValueError("Enter a non-blank query of at most 128 UTF-8 bytes without NUL.")
        return query


class SearchInput(Input):
    language: Literal["java", "c"] = "java"
    threads: WorkerCount = 1


class BenchmarkInput(Input):
    threads: list[Literal[2, 4, 8, 16]] = Field(min_length=1, max_length=4)
    repetitions: int = Field(ge=3, le=31)

    @field_validator("threads")
    @classmethod
    def unique(cls, counts):
        if len(set(counts)) != len(counts) or any(count not in THREADS for count in counts):
            raise ValueError("Use distinct parallel thread counts.")
        return counts


@dataclass
class Job:
    id: str
    kind: str
    status: str = "queued"
    message: str = "Waiting for the engine"
    result: dict | None = None
    results: list = field(default_factory=list)
    paths: list[Path] = field(default_factory=list)
    telemetry: dict | None = None
    task: asyncio.Task | None = None

    def public(self):
        return {"id": self.id, "kind": self.kind, "status": self.status, "message": self.message, "result": self.result}


class Jobs:
    def __init__(self):
        self.items = OrderedDict()
        self.engine = asyncio.Lock()
        self.upload = asyncio.Lock()

    def get(self, identifier, *kinds):
        job = self.items.get(identifier)
        if not job or (kinds and job.kind not in kinds):
            raise HTTPException(404, "Run not found. It may have expired; start another run.")
        return job

    def submit(self, kind, action):
        if sum(job.status in Active for job in self.items.values()) >= 4:
            raise HTTPException(429, "The engine queue is full. Wait for a run to finish or cancel it.")
        while len(self.items) >= 12:
            oldest = next(key for key, job in self.items.items() if job.status not in Active)
            del self.items[oldest]
        job = Job(uuid4().hex, kind)
        self.items[job.id] = job
        job.task = asyncio.create_task(self.run(job, action))
        return job.public()

    async def run(self, job, action):
        try:
            async with self.engine:
                job.status = "running"
                job.message = "Preparing the run"
                job.result = await action(job)
                job.status, job.message = "completed", "Run complete"
        except asyncio.CancelledError:
            job.status, job.message = "cancelled", "Run cancelled"
        except (ValueError, FileNotFoundError) as error:
            job.status, job.message = "failed", str(error)
        except Exception:
            logging.exception("Run failed")
            job.status, job.message = "failed", "The run failed. Check the server log and try again."

    async def cancel(self, job):
        if job.status in Active:
            task = job.task
            if task.cancelling() == 0:
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            job.status, job.message = "cancelled", "Run cancelled"


@asynccontextmanager
async def lifespan(app):
    app.state.jobs = Jobs()
    yield
    await asyncio.gather(*(app.state.jobs.cancel(job) for job in app.state.jobs.items.values()))


app = FastAPI(title="Search Engine", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")


@app.get("/api/system")
def system():
    return system_info()


@app.get("/api/datasets")
def dataset_list():
    return datasets()


@app.post("/api/datasets", status_code=201)
async def upload(request: Request):
    length = request.headers.get("content-length", "")
    if not length.isdecimal():
        raise HTTPException(411, "Upload must provide Content-Length.")
    if int(length) > MAX_BATCH + 2 * 1024 * 1024:
        raise HTTPException(413, "The dataset is too large. The maximum is 64 MiB.")
    async with request.form(max_files=MAX_FILES, max_fields=1, max_part_size=512) as form:
        files = form.getlist("files")
        label = form.get("label", "Custom dataset")
        if (
            not 1 <= len(files) <= MAX_FILES or not all(isinstance(file, UploadFile) for file in files)
            or not isinstance(label, str) or not 1 <= len(label.strip()) <= 70
            or any(ord(character) < 32 for character in label)
        ):
            raise HTTPException(422, f"Choose between 1 and {MAX_FILES:,} .txt files and enter a valid dataset name.")
        try:
            async with request.app.state.jobs.upload:
                return await asyncio.to_thread(store_upload, label.strip(), files)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None


def ensure_available(dataset):
    if dataset.startswith("custom-"):
        try:
            custom_metadata(dataset)
        except FileNotFoundError:
            raise HTTPException(404, "This dataset no longer exists. Choose another dataset.") from None


async def prepare(dataset, job):
    job.message = "Preparing documents (first-time generation may take a moment)"
    preparation = asyncio.create_task(asyncio.to_thread(snapshot, dataset))
    try:
        return await asyncio.shield(preparation)
    except asyncio.CancelledError:
        # Let an atomic dataset write finish while the engine lane is still reserved.
        await asyncio.gather(preparation, return_exceptions=True)
        raise


@app.post("/api/search", status_code=202)
@app.post("/api/telemetry", status_code=202)
async def search(params: SearchInput, request: Request):
    ensure_available(params.dataset)

    async def action(job):
        meta, paths = await prepare(params.dataset, job)
        job.message = "Scanning documents"
        with TemporaryDirectory() as directory:
            manifest = write_manifest(directory, paths)
            raw = await execute(params.language, manifest, params.query, params.threads)
        job.paths = paths
        job.results = raw.pop("results")
        job.telemetry = raw.pop("telemetry")
        return {**raw, "elapsed_ns": raw["samples_ns"][0], "query": params.query, "language": params.language,
                "threads": params.threads, "dataset": meta}

    return request.app.state.jobs.submit("search", action)


@app.post("/api/benchmark", status_code=202)
async def start_benchmark(params: BenchmarkInput, request: Request):
    ensure_available(params.dataset)

    async def action(job):
        meta, paths = await prepare(params.dataset, job)
        return await benchmark(params, meta, paths, job)

    return request.app.state.jobs.submit("benchmark", action)


@app.post("/api/validation", status_code=202)
async def start_validation(request: Request):
    return request.app.state.jobs.submit("validation", validate)


@app.get("/api/jobs/{identifier}")
async def status(identifier: str, request: Request):
    return request.app.state.jobs.get(identifier).public()


@app.delete("/api/jobs/{identifier}")
async def cancel(identifier: str, request: Request):
    jobs = request.app.state.jobs
    job = jobs.get(identifier)
    await jobs.cancel(job)
    return job.public()


def completed(request, identifier, kind):
    job = request.app.state.jobs.get(identifier, kind)
    if job.status != "completed":
        raise HTTPException(409, "This run does not have completed results.")
    return job


@app.get("/api/search/{identifier}/results")
async def search_results(identifier: str, request: Request, page: Annotated[int, Query(ge=1, le=50_000)] = 1,
                         size: Annotated[int, Query(ge=1, le=30)] = 5):
    job = completed(request, identifier, "search")
    first = (page - 1) * size
    return {"total": len(job.results), "page": page, "items": [
        {**item, "name": job.paths[item["index"]].name} for item in job.results[first:first + size]
    ]}


@app.get("/api/search/{identifier}/documents/{index}")
async def document(identifier: str, index: int, request: Request):
    job = completed(request, identifier, "search")
    if not 0 <= index < len(job.paths):
        raise HTTPException(404, "Document not found")
    path = job.paths[index]
    try:
        if path.is_symlink() or path.parent.is_symlink():
            raise FileNotFoundError
        text = (await asyncio.to_thread(path.read_bytes)).decode("utf-8")
    except (OSError, UnicodeError):
        raise HTTPException(404, "The document is no longer available.") from None
    return {"name": path.name, "text": text}


@app.get("/api/telemetry/{identifier}")
async def telemetry(identifier: str, request: Request):
    job = completed(request, identifier, "search")
    return job.telemetry


@app.get("/api/export/{identifier}/{format}")
async def export(identifier: str, format: Literal["csv", "json"], request: Request):
    job = completed(request, identifier, "benchmark")
    headers = {"Content-Disposition": f'attachment; filename="search-engine-benchmark.{format}"'}
    if format == "json":
        return JSONResponse(job.result, headers=headers)
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(job.result["rows"][0]))
    writer.writeheader()
    writer.writerows(job.result["rows"])
    return Response(out.getvalue(), media_type="text/csv", headers=headers)


@app.get("/api/documentation/{document_name}")
def documentation(document_name: str):
    documents = {"readme": ROOT / "README.md", **{
        key: ROOT / "docs" / f"{key}.md" for key in ("proposal", "architecture", "report", "viva", "validation")
    }}
    path = documents.get(document_name)
    if not path or not path.is_file():
        raise HTTPException(404, "Documentation not found")
    return FileResponse(path, media_type="text/plain; charset=utf-8")


DIST = ROOT / "frontend" / "dist"
if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/")
def index():
    if not (DIST / "index.html").is_file():
        return Response("Build the frontend first: cd frontend && npm ci && npm run build", media_type="text/plain", status_code=503)
    return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
