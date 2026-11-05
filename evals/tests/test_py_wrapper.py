import shutil
import subprocess

from harness.golden import ROOT


def run_wrapper(root, *args):
    (root / "scripts").mkdir(exist_ok=True)
    shutil.copy(ROOT / "scripts" / "py.sh", root / "scripts" / "py.sh")
    return subprocess.run(["sh", str(root / "scripts" / "py.sh"), *args], capture_output=True, text=True, check=True).stdout


def test_usa_o_python_do_venv_quando_existe(tmp_path):
    fake = tmp_path / ".venv" / "bin" / "python"
    fake.parent.mkdir(parents=True)
    fake.write_text('#!/bin/sh\necho "venv $*"\n', encoding="utf-8")
    fake.chmod(0o755)
    assert run_wrapper(tmp_path, "-m", "pytest").strip() == "venv -m pytest"


def test_sem_venv_usa_o_python3_do_sistema(tmp_path):
    assert run_wrapper(tmp_path, "-c", "print('sistema')").strip() == "sistema"
