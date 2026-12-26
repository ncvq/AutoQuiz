# AutoQuiz 2.0.0 · Saved answers, guided filling and model options

Since **v1.9.0**, AutoQuiz adds local answer profiles, safer multi-section filling and clearer recovery when forms or permissions get in the way. Your existing answers stay in place, and AutoQuiz leaves submission to you.

## What changed since v1.9.0

- **Setup and optional personal answers.** A welcome page guides first-run setup and stores preferences. You can optionally recognize personal fields and include those entries in a downloaded answer key. Personal answers are kept local and excluded from model guesses.
- **Saved answer profiles.** Save named profiles in the browser and reuse them on later forms. Review memory can learn from answers you confirm, scoped to a hashed form address. Saved profiles and memory stay in the local browser profile.
- **Answer keys before AI.** AutoQuiz checks saved JSON and review memory before asking a model, then requests suggestions only for unanswered fields. Quick Fill applies matching saved answers.
- **Multi-section chat workflow.** Copy prompts for current and later Google Forms sections, paste replies back for review, edit proposed answers and continue across sections. Follow-up chat context is stored for the tab session, with recognized personal answers excluded.
- **Batch suggestions and model discovery.** Local and Cloud can request answers for up to five missing questions at a time. Local can list installed Ollama models.
- **More controlled filling.** AutoQuiz can pause and resume, report results by section, jump to a section, retry rejected writes without asking AI again, and undo only answers that have not since changed. Required checks can stop Auto-next before moving forward.
- **Better recovery.** Changed forms and rejected writes are reported with recovery actions. Retrying preserves your edits and avoids repeating successful writes.

## Upgrading

Install the updated extension ZIP. Existing JSON answer keys remain supported. Saved profiles and review memory are stored locally in your browser profile and are not encrypted. Review suggested and remembered answers before submitting a form.

## Installation

**Download [AutoQuiz-2.0.zip](https://github.com/ncvq/autoquiz/raw/refs/heads/main/releases/AutoQuiz-2.0.zip)** or select it under release assets. Choose your installation method below.

| Your browser | What to do with the ZIP |
| --- | --- |
| Chrome, Chromium, Edge, Brave, Opera, Opera GX, Vivaldi and other compatible Chromium browsers | **Extract it.** Go to **Manage extensions**, enable **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`. Keep that folder in place. |
| Firefox 140+, Zen and compatible Firefox derivatives | **Keep it zipped.** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the ZIP. Repeat after restarting the browser. |
| Safari on Mac · experimental | **Safari → Settings → Developer → Add Temporary Extension**. Select the ZIP. Reload after quitting or after 24 hours. |
| Firefox 142+ on Android · experimental | **Extract on a computer** and use [Mozilla’s development tools](https://github.com/ncvq/autoquiz/blob/main/README.md#firefox-for-android). |

Chromium passed the sample fill. Other listed browsers and live model connections remain unverified for this package. The ZIP does not include an iPhone or iPad app.

Open a form and choose **Extensions → AutoQuiz**. Pick an answer source, fill the unanswered fields and review before submitting.

### Optional downloads

- The MCPB companion remains available separately for Claude Desktop. Install the browser ZIP first.
- **Source code (zip)** contains the demo, CLI, Codex setup and web companion. Extract it if you need those files. The demo is in `examples/` and the launchers are in `tools/`.

[Installation and first run](https://github.com/ncvq/autoquiz/blob/main/README.md#install-the-extension) · [Answer sources](https://github.com/ncvq/autoquiz/blob/main/README.md#choose-an-answer-source) · [Privacy](https://github.com/ncvq/autoquiz/blob/main/docs/PRIVACY.md)
