"""Incremental native Windows setup, shared by the CMD entry points."""
import hashlib
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import sysconfig

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)


def run(*args):
    print('>', subprocess.list2cmdline([str(a) for a in args]), flush=True)
    subprocess.run([str(a) for a in args], check=True)


def stale(outputs, sources):
    return any(not p.exists() for p in outputs) or max(p.stat().st_mtime for p in sources) > min(p.stat().st_mtime for p in outputs)


def main():
    if sys.version_info < (3, 11) or not sysconfig.get_platform().startswith('win'):
        raise RuntimeError('Use Windows CPython 3.11+ (python.org). Set SEARCH_ENGINE_PYTHON to its python.exe if needed.')
    for tool in ('java', 'javac', 'gcc', 'node', 'npm.cmd'):
        if not shutil.which(tool):
            raise RuntimeError(f'Missing {tool}. Install JDK 17+, MinGW-w64 GCC with winpthreads, and Node.js 20.19+ or 22.12+.')
    venv = Path(os.environ.get('SEARCH_ENGINE_VENV', '.venv')).resolve()
    python = venv / 'Scripts/python.exe'
    if not python.exists():
        run(sys.executable, '-m', 'venv', venv)
    requirements = ROOT / 'backend/requirements.txt'
    stamp = venv / '.requirements.sha256'
    digest = hashlib.sha256(requirements.read_bytes()).hexdigest()
    dependencies_ok = subprocess.run([str(python), '-c', 'import fastapi, uvicorn, multipart, httpx2, psutil'], capture_output=True).returncode == 0
    if not dependencies_ok or not stamp.exists() or stamp.read_text() != digest:
        run(python, '-m', 'pip', 'install', '-r', requirements)
        stamp.write_text(digest)
    outputs = [ROOT / 'build/c-sequential.exe', ROOT / 'build/c-parallel.exe', ROOT / 'build/java/SequentialSearch.class', ROOT / 'build/java/ParallelSearch.class']
    sources = list((ROOT / 'c-engine').glob('*.[ch]')) + list((ROOT / 'java-engine').glob('*.java')) + [ROOT / 'scripts/build-engines.bat']
    if stale(outputs, sources):
        run(os.environ.get('COMSPEC', 'cmd.exe'), '/d', '/c', 'scripts\\build-engines.bat')
    frontend = ROOT / 'frontend'
    lock = frontend / 'package-lock.json'
    npm = shutil.which('npm.cmd')
    marker = frontend / 'node_modules/.windows-lock.sha256'
    lock_digest = hashlib.sha256(lock.read_bytes()).hexdigest()
    if not marker.exists() or marker.read_text() != lock_digest:
        reusable = not marker.exists() and (frontend / 'node_modules/.package-lock.json').exists()
        if reusable:
            reusable = subprocess.run([npm, '--prefix', str(frontend), 'ls', '--depth=0'], capture_output=True).returncode == 0
        if not reusable:
            run(npm, '--prefix', frontend, 'ci')
        marker.write_text(lock_digest)
    web_sources = [p for p in frontend.rglob('*') if p.is_file() and not {'node_modules', 'dist', 'test-results', 'playwright-report'} & set(p.relative_to(frontend).parts)]
    if stale([frontend / 'dist/index.html'], web_sources + [marker]):
        run(npm, '--prefix', frontend, 'run', 'build')
    print('Windows setup complete.', flush=True)
    if '--run' in sys.argv:
        port = int(os.environ.get('SEARCH_ENGINE_PORT', '8765'))
        candidates = [port] if 'SEARCH_ENGINE_PORT' in os.environ else range(port, port + 11)
        for candidate in candidates:
            with socket.socket() as probe:
                try:
                    probe.bind(('127.0.0.1', candidate))
                except OSError:
                    continue
            port = candidate
            break
        else:
            raise RuntimeError('The application port is in use. Stop the other server or set SEARCH_ENGINE_PORT to a free port.')
        print(f'Open http://127.0.0.1:{port} (Ctrl+C to stop).', flush=True)
        run(python, '-m', 'uvicorn', 'backend.app:app', '--host', '127.0.0.1', '--port', str(port))


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, ValueError, OSError, subprocess.CalledProcessError) as exc:
        print(f'Windows startup failed: {exc}', file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        pass
