# AutoQuiz 1.9.0 · One browser extension with chat and assistant support

Since **v1.2.6**, AutoQuiz has expanded from a Firefox and Zen extension to a shared package for Firefox and Chromium browsers. You can now bring answers back from a web chat or connect an assistant directly. AutoQuiz preserves existing answers and leaves final submission to you.

## What changed since v1.2.6

- **One extension ZIP.** Chrome, Edge, Brave and other compatible Chromium browsers use the same download as Firefox and Zen. The popup fits narrow screens. Safari on Mac and Firefox for Android are experimental.
- **ChatGPT and Claude without an API key.** Under **Answer key**, copy a prompt for the current page, paste the reply back and preview answers before applying them. AutoQuiz never reads your chat. If the form changes, generate a fresh prompt.
- **Connected assistants.** The new **MCP** tab connects to Codex, Claude Desktop, Claude Code, Google Antigravity, Cursor, VS Code and other local MCP clients. Assistants can scan unanswered questions, propose or apply answers and check progress. The popup provides setup commands for your operating system. A graphical launcher supports Codex and the web companion.
- **Two ways to share a form.** Choose **This tab** to approve answers for each section. **Google Forms links** lets the assistant open respondent links in your signed-in browser and fill them automatically without per-section approval. Each automatic fill requires a single-use scan ID. **Stop sharing** disconnects the assistant and cancels pending work.
- **Experimental web connections.** Eligible ChatGPT Web and Claude Web accounts can connect through a companion running on your computer. It uses a temporary public HTTPS address and OAuth. The assistant can receive form content and the shared URL. Only share forms you have permission to disclose.
- **Visible progress and controls.** Watch confirmed answers scroll into view in the foreground tab. The popup shows the shared form, questions checked in the current section, total answers filled and remaining web authorization time. **Cancel fill** keeps completed answers and leaves the connection open.
- **Connection recovery and form checks.** Each bridge accepts one browser at a time. AutoQuiz retries dropped idle connections, offers **Reconnect now** and reports port conflicts and disconnects. **Connection details** shows the browser, address and last response. AutoQuiz rechecks the shared page before filling and handles Chromium reordering question properties without falsely reporting a changed form. Review partial fills before retrying.
- **CLI and packaging.** MCP adds scan, fill and status tools, including an optional separate Chromium session with OCR fallback. That session applies validated answers immediately and rejects overlapping requests. Sources now live in `src/`, demos in `examples/`, setup and packaging scripts in `tools/`, and builds in `releases/`. Tests cover the packaged Chromium extension, chat review, pairing, cancellation and recovery.

## Upgrading

Existing JSON answer keys, local Ollama and cloud presets still work. If you use MCP, **update the extension and companion together**. Restart your local client or web companion from the updated project, or reinstall the Claude Desktop MCPB. Rerun Codex setup if you moved the project.

[Local setup instructions](https://github.com/ncvq/autoquiz/blob/main/README.md#watch-a-local-assistant-fill-a-form) explain how to pair each client using its own port and private code. Keep the code out of chat. If you already have Antigravity or Cursor settings, merge the printed entry into your configuration. Setup leaves existing files in place.

## Installation

**Download [AutoQuiz-1.9.0.zip](https://github.com/ncvq/autoquiz/raw/refs/heads/main/releases/AutoQuiz-1.9.0.zip)** or select it under release assets. Choose your installation method below.

| Your browser | What to do with the ZIP |
| --- | --- |
| Chrome, Chromium, Edge, Brave, Opera, Opera GX, Vivaldi and other compatible Chromium browsers | **Extract it.** Go to **Manage extensions**, enable **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`. Keep that folder in place. |
| Firefox 140+, Zen and compatible Firefox derivatives | **Keep it zipped.** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the ZIP. Repeat after restarting the browser. |
| Safari on Mac · experimental | **Safari → Settings → Developer → Add Temporary Extension**. Select the ZIP. Reload after quitting or after 24 hours. |
| Firefox 142+ on Android · experimental | **Extract on a computer** and use [Mozilla’s development tools](https://github.com/ncvq/autoquiz/blob/main/README.md#firefox-for-android). |

Chromium passed the sample fill. Google Chrome and Zen checks were on 1.7.0. Other listed browsers remain unverified. The ZIP does not include an iPhone or iPad app.

Open a form and choose **Extensions → AutoQuiz**. Pick an answer source, fill the unanswered fields and review before submitting.

### Optional downloads

- **AutoQuiz-1.9.0.mcpb** adds the companion to Claude Desktop. Install the browser ZIP first.
- **Source code (zip)** contains the demo, CLI, Codex setup and web companion. Extract it if you need those files. The demo is in `examples/` and the launchers are in `tools/`. For Codex or web setup, use the popup’s **Different folder** instructions if the folder name differs from `autoquiz-main`.

[Installation and first run](https://github.com/ncvq/autoquiz/blob/main/README.md#install-the-extension) · [Answer sources](https://github.com/ncvq/autoquiz/blob/main/README.md#choose-an-answer-source) · [Privacy](https://github.com/ncvq/autoquiz/blob/main/docs/PRIVACY.md)
