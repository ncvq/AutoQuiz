#!/usr/bin/env python3
"""Desktop launcher for Codex and the AutoQuiz web companion."""
import os
import shutil
import subprocess
import tkinter as tk
from tkinter import ttk
from pathlib import Path

root = tk.Tk()
root.title("AutoQuiz Setup")
frame = ttk.Frame(root, padding=24)
frame.pack()
ttk.Label(frame, text="AutoQuiz Companion", font=("TkDefaultFont", 17, "bold")).pack(anchor="w")
message = tk.StringVar(value="Choose a web chat or Codex. Starting the web companion only pairs it locally. Start the tunnel separately in the AutoQuiz popup.")
ttk.Label(frame, textvariable=message, wraplength=380, justify="left").pack(pady=14, anchor="w")
code = tk.StringVar()

web_process = None

def stop_web():
    global web_process
    if web_process and web_process.poll() is None:
        web_process.terminate()
        web_process.wait(timeout=6)
    web_process = None
    code.set("")
    copy.config(state="disabled", text="Copy private code")
    web.config(text="Start web companion")
    codex.config(state="normal")
    message.set("Web companion stopped.")

def toggle_web():
    global web_process
    if web_process:
        stop_web()
        return
    try:
        web_process = subprocess.Popen(["node", str(Path(__file__).resolve().parent / "web-companion.js"), "--print-code"],
                                       stdout=subprocess.PIPE, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        private = web_process.stdout.readline().strip()
        if not private:
            raise OSError()
    except OSError:
        stop_web()
        message.set("Could not start the web companion. Check Node.js 22.12+ and the extracted AutoQuiz source folder.")
        return
    code.set(private)
    web.config(text="Stop web companion")
    codex.config(state="disabled")
    copy.config(text="Copy private code", state="normal")
    message.set("Keep this window open. In AutoQuiz → MCP choose Claude Web or ChatGPT Web. Paste the private code and click Start web connection.")

def close():
    stop_web()
    root.destroy()

root.protocol("WM_DELETE_WINDOW", close)

def setup():
    directory = Path(__file__).resolve().parent
    env = os.environ.copy()
    env["PATH"] += os.pathsep + str(Path.home() / ".local/bin")
    node = shutil.which("node", path=env["PATH"])
    if not node or not shutil.which("codex", path=env["PATH"]):
        message.set("Install Node.js 22.12 or newer and Codex CLI first. For ChatGPT or Claude websites, use the web companion from the MCP tab instead.")
        return
    try:
        subprocess.run([node, str(directory / "setup-codex.js")], env=env, check=True,
                       capture_output=True, timeout=15)
        code.set((Path.home() / ".autoquiz/pairing-code").read_text().strip())
    except (OSError, subprocess.SubprocessError):
        message.set("Setup failed. Check your Codex installation and confirm the AutoQuiz folder is intact.")
        return
    copy.config(state="normal")
    message.set("Restart Codex. On your form open AutoQuiz → MCP → Codex. Paste your private code and choose your access mode and connect. Keep it out of chat.")

def copy_code():
    root.clipboard_clear()
    root.clipboard_append(code.get())
    copy.config(text="Copied")

codex = ttk.Button(frame, text="Set up Codex", command=setup)
codex.pack(fill="x")
web = ttk.Button(frame, text="Start web companion", command=toggle_web)
web.pack(fill="x", pady=5)
copy = ttk.Button(frame, text="Copy private code", state="disabled", command=copy_code)
copy.pack(fill="x", pady=8)
root.mainloop()
