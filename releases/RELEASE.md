# AutoQuiz 1.9.0 · Watch local assistants fill forms

Choose **Google Antigravity**, **Cursor**, **VS Code**, **Claude Code** or **Other local MCP client** in AutoQuiz. Run the setup command from the extracted project and paste the full pairing code into the extension. [Local setup guide](https://github.com/ncvq/autoquiz/blob/main/README.md#watch-a-local-assistant-fill-a-form)

Keep the form visible to follow each answer. Submission remains manual. Existing Antigravity and Cursor settings files are preserved. Setup prints the entry to merge if necessary.

**Update the extension and companion together.** Restart Codex or the web companion from the updated project, or reinstall the Claude Desktop MCPB. The MCP popup now shows the shared form, questions checked in the current section, answers filled so far and remaining web authorization time. Expand **Connection details** to check the browser, bridge address and last response. Use **Reconnect now** during a retry countdown or **Cancel fill** to stop a job without disconnecting.

AutoQuiz pairs one browser per bridge, retries dropped polls and reports disconnects and port conflicts. Overlapping CLI requests return a busy message. Review any partially filled form before retrying.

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
