"""Run a synthetic one-title test against an installed local Ollama model."""
import argparse
import os
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

from desktop_test import run, work, sync_playwright


def check_model(model):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        host = f"127.0.0.1:{sock.getsockname()[1]}"
    url = "http://" + host + "/v1"
    env = dict(os.environ, OLLAMA_HOST=host, OLLAMA_NO_CLOUD="1",
               OLLAMA_CONTEXT_LENGTH="2048", OLLAMA_NUM_PARALLEL="1",
               OLLAMA_KEEP_ALIVE="0", OLLAMA_MAX_LOADED_MODELS="1")

    def scenario(page, ctx, button, invoke, saved):
        profile = dict(id="fermata-local-smoke", url=url, model=model, fast=True)
        if model not in invoke("models", profile=profile):
            raise RuntimeError("Requested model is unavailable locally. No download performed.")
        print("Model discovery OK", model)
        start = time.monotonic()
        result = invoke("analyze", profile=profile, extended=False, rows=[
            dict(id="demo-1", original="歌名《灯塔实验曲》 演唱：测试歌手甲")
        ])
        print("Response in", round(time.monotonic() - start, 1), "seconds", result)
        assert len(result["result"]) == 1
        row = result["result"][0]
        assert row["id"] == "demo-1" and row["evidence"]
        assert "灯塔实验曲" in row["title"] and "测试歌手甲" in row["artist"]

    with (work / "ollama-test.log").open("w") as log:
        proc = subprocess.Popen(["ollama.exe", "serve"], env=env, stdout=log,
                                stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            for _ in range(60):
                if proc.poll() is not None:
                    raise RuntimeError("Temporary Ollama server exited")
                try:
                    with urlopen(url + "/models", timeout=1) as res:
                        if res.status == 200:
                            break
                except OSError:
                    time.sleep(0.5)
            else:
                raise TimeoutError("Temporary Ollama server is not ready")
            with tempfile.TemporaryDirectory(dir=work, ignore_cleanup_errors=True) as folder:
                with sync_playwright() as playwright:
                    run(playwright, folder, scenario=scenario)
                time.sleep(4)
        finally:
            proc.terminate()
            proc.wait(timeout=10)
            print("Temporary server closed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="qwen3:4b")
    check_model(parser.parse_args().model)
    print("PASS Ollama")
