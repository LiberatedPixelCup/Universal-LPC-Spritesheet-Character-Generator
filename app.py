import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 5173
URL = f"http://{HOST}:{PORT}"
STARTUP_TIMEOUT_SECONDS = 30


def require_node() -> str:
    node = shutil.which("node")
    if node is None:
        raise RuntimeError("Node.js não foi encontrado no PATH.")

    try:
        result = subprocess.run(
            [node, "--version"],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as error:
        raise RuntimeError(f"Não foi possível executar Node.js: {error}") from error
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        raise RuntimeError(
            "O Node.js não conseguiu iniciar. Corrija a instalação do Node.js "
            "antes de executar o app."
            + (f"\nDetalhes: {detail}" if detail else "")
        )

    npm = shutil.which("npm")
    if npm is None:
        raise RuntimeError("npm não foi encontrado no PATH.")
    return npm


def wait_for_vite(process: subprocess.Popen[bytes]) -> None:
    deadline = time.monotonic() + STARTUP_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(
                f"O servidor Vite encerrou durante a inicialização "
                f"(código {process.returncode}). Veja as mensagens acima."
            )

        try:
            with urllib.request.urlopen(URL, timeout=1):
                return
        except (urllib.error.URLError, TimeoutError, OSError):
            time.sleep(0.25)

    raise RuntimeError(
        f"O servidor Vite não respondeu em {URL} após "
        f"{STARTUP_TIMEOUT_SECONDS} segundos."
    )


def stop_vite(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return

    try:
        process.terminate()
    except ProcessLookupError:
        return
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def main() -> int:
    try:
        npm = require_node()
    except RuntimeError as error:
        print(f"Não foi possível iniciar o app: {error}", file=sys.stderr)
        return 1

    try:
        import webview
    except ModuleNotFoundError as error:
        if error.name == "webview":
            print(
                "pywebview não está instalado. Instale as dependências Python com "
                "`python -m pip install -r requirements.txt`.",
                file=sys.stderr,
            )
        else:
            print(
                f"Não foi possível carregar o backend gráfico do pywebview: {error}",
                file=sys.stderr,
            )
        return 1
    except ImportError as error:
        print(
            f"Não foi possível carregar o backend gráfico do pywebview: {error}",
            file=sys.stderr,
        )
        return 1

    vite = subprocess.Popen(
        [
            npm,
            "run",
            "dev",
            "--",
            "--host",
            HOST,
            "--port",
            str(PORT),
            "--strictPort",
        ],
        cwd=ROOT,
    )
    try:
        wait_for_vite(vite)
        webview.create_window("LPC Spritesheet Character Generator", URL)
        webview.start(private_mode=False)
    except RuntimeError as error:
        print(f"Não foi possível iniciar o app: {error}", file=sys.stderr)
        return 1
    finally:
        stop_vite(vite)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
