# [![AutoQuiz](docs/assets/autoquiz-banner.svg)](docs/assets/autoquiz-demo.mp4 "Watch the full-screen demo (1 min 21 sec)")

**[Install AutoQuiz 2.0.0 for Firefox](https://addons.mozilla.org/firefox/addon/autoquiz/)** · [Watch the demo](docs/assets/autoquiz-demo.mp4) · [User guide](docs/GUIDE.md) · [Privacy](docs/PRIVACY.md)

AutoQuiz fills blank fields in Google Forms and other web forms using saved answers or AI suggestions. It keeps your existing answers. **You review and submit the form yourself.**

## Install the extension

### Firefox

1. Open [AutoQuiz on Firefox Add-ons](https://addons.mozilla.org/firefox/addon/autoquiz/) in Firefox 140 or later.
2. Select **Add to Firefox** and confirm the installation.
3. Choose an answer source on the setup page. You can change it later under **AutoQuiz → Setup**.

### Firefox for Android

Open the [same listing](https://addons.mozilla.org/firefox/addon/autoquiz/) in Firefox for Android 142 or later. After installation, open AutoQuiz from the browser’s **Extensions** menu.

### Other browsers

- **Chrome, Edge, Brave and other Chromium browsers** — [Download the project](https://github.com/ncvq/AutoQuiz/archive/refs/heads/main.zip), extract it, enable **Developer mode** on the Extensions page and choose **Load unpacked**. Select the `src/extension` folder.
- **Zen and other browsers** — See the [manual installation guide](docs/GUIDE.md#browser-setup) for temporary installs and experimental Safari support.

The [1.9.0 browser ZIP](releases/AutoQuiz-1.9.0.zip) is an older download. For AutoQuiz 2.0.0 on Firefox, use the Mozilla listing above.

## Choose an answer source

Open a form and select **AutoQuiz** in your browser’s Extensions menu. Web chat and JSON files work without an API key or a separate app.

### Web chat

1. Under **Answer key**, choose ChatGPT, Claude, Gemini or another web chat.
2. Check the prompt for sensitive information. On Google Forms, **Auto-next** includes later sections and branches. Turn it off to share only the current page.
3. Select **Copy & open**, then paste the prompt into the chat and send it. For another chat, use **Copy prompt**.
4. Copy the full reply. Return to the same form tab, reopen AutoQuiz and paste it into **Paste the reply**.
5. Review the suggested answers. Edit any answer or clear it to skip that question, then select **Apply answers**.

### JSON answer key

Choose **Answer key → JSON file**. Drop your file into the popup or select **Choose JSON file**. Reopen AutoQuiz on the form and select **Fill unanswered fields**.

Use **Quick Fill · JSON** to reuse a saved file. To create your own, start with **Export answer key** and follow the [answer key guide](docs/GUIDE.md#fill-with-your-own-answers).

## Review your form

- **Pause** and **Resume** let you check progress during a fill.
- Open **Fill report** to find skipped questions or retry failed answers.
- **Undo last fill** restores supported fields in the current section if you haven’t edited them. [See undo limits](docs/GUIDE.md#pause-review-and-undo).

## Try the demo

1. [Download the project ZIP](https://github.com/ncvq/AutoQuiz/archive/refs/heads/main.zip) and extract it. In Chromium browsers, enable **Allow access to file URLs** in AutoQuiz’s extension settings for this test.
2. Open [examples/demo.html](examples/demo.html) from the extracted folder in your browser.
3. Import [demo.answers.json](examples/demo.answers.json) using the [JSON steps above](#json-answer-key). Check that all four questions are filled.

## More options

[Profiles and saved answers](docs/GUIDE.md#fill-options) · [Cloud APIs](docs/GUIDE.md#cloud-providers-and-presets) · [Local Ollama](docs/GUIDE.md#allowing-local-ollama-requests) · [MCP assistants](docs/GUIDE.md#assistant-guide) · [Command line](docs/GUIDE.md#command-line) · [MIT license](LICENSE)
