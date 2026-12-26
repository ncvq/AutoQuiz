# [![AutoQuiz](docs/assets/autoquiz-banner.svg)](docs/assets/autoquiz-demo.mp4 "Watch the full-screen demo (1 min 21 sec)")

AutoQuiz fills unanswered fields in your current browser tab and keeps existing answers. **Review the results and submit the form yourself.**

[Install the extension](#install-the-extension) · [Try the demo](#try-the-demo) · [Choose an answer source](#choose-an-answer-source) · [Run the CLI](#command-line) · [Privacy](docs/PRIVACY.md)

## Release downloads

**[Download AutoQuiz-1.9.0.zip](releases/AutoQuiz-1.9.0.zip)** for the browsers listed below. On the GitHub file page, click **Download raw file**. In a release, select that same filename under **Assets**.

| Download | When you need it |
| --- | --- |
| [AutoQuiz-1.9.0.zip](releases/AutoQuiz-1.9.0.zip) | **Start here.** The browser extension includes Local, Cloud, Answer key and MCP. |
| [AutoQuiz-1.9.0.mcpb](releases/AutoQuiz-1.9.0.mcpb) | Optional companion for [Claude Desktop](#connect-claude-desktop). |
| [Full project ZIP](https://github.com/ncvq/autoquiz/archive/refs/heads/main.zip) | Extract for the [demo](#try-the-demo), [CLI](#command-line), [Codex](#connect-codex) or [web companion](#web-mcp). Both downloads are in `releases/`. |

## Install the extension

Use **AutoQuiz-1.9.0.zip** for every route below. Choose your browser first.

| Browser | Installation |
| --- | --- |
| Google Chrome, Chromium, Microsoft Edge, Brave | [Extract and load the folder](#chromium-browsers) |
| Opera, Opera GX, Vivaldi, Arc, Yandex Browser, Naver Whale, Thorium, ungoogled-chromium | [Chromium instructions](#chromium-browsers) if **Load unpacked** is available |
| Firefox 140+, Firefox ESR 140+, Developer Edition, Nightly, Zen | [Load the ZIP temporarily](#firefox-and-zen) |
| LibreWolf, Waterfox, Floorp, other Firefox derivatives | [Firefox instructions](#firefox-and-zen) if based on Gecko 140+ with temporary add-ons enabled |
| Safari on Mac | [Add a temporary extension](#safari-on-mac) · experimental |
| Firefox 142+ on Android | [Load from a development computer](#firefox-for-android) · experimental |

**Test coverage** — Google Chrome and Playwright Chromium filled the demo. Zen loaded the ZIP and responded to a background status check. The other entries are compatibility paths to try. Browser policies and extension APIs vary. [Orion’s Chrome and Firefox compatibility](https://help.kagi.com/orion/support-and-community/troubleshooting/troubleshooting-extension-issues.html) is experimental. If your browser only accepts store downloads, this ZIP cannot be installed directly.

### Chromium browsers

1. Extract **AutoQuiz-1.9.0.zip** into a folder you can keep. Check that you see `manifest.json` alongside `panel.html`.
2. Open **Manage extensions**. In Chrome or Chromium enter `chrome://extensions`, in Edge `edge://extensions`, in Brave `brave://extensions`, in [Opera or Opera GX](https://help.opera.com/en/extensions/testing/) `opera:extensions`, or in [Vivaldi](https://help.vivaldi.com/desktop/appearance-customization/extensions/) `vivaldi://extensions`.
3. Enable **Developer mode** and click **Load unpacked**. Select the folder containing `manifest.json`. Selecting the whole project folder will give a missing manifest error.
4. Open a form. Click **Extensions** and pin **AutoQuiz** for easy access. Click the AutoQuiz icon while the form tab is active.

Keep the extracted extension folder in place. To update, extract the updated extension ZIP over the same files and click **Reload** on the AutoQuiz card. Use a current desktop browser based on Chromium 121 or newer with unpacked extension support. [Shared manifest compatibility](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background#browser_support) · [Chrome installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

### Firefox and Zen

1. Open `about:debugging#/runtime/this-firefox` in the address bar.
2. Click **Load Temporary Add-on** and select **AutoQuiz-1.9.0.zip**. From source, you can also select `autoquiz-main/src/extension/manifest.json`.
3. Open a form, click **Extensions** and select **AutoQuiz**. Use the gear menu to pin it to the toolbar.

**Repeat steps 1 and 2 after restarting the browser.** [Mozilla temporary installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

### Safari on Mac

1. In **Safari → Settings → Advanced**, enable **Show features for web developers**.
2. Under **Settings → Developer**, click **Add Temporary Extension**. Authenticate if asked and select **AutoQuiz-1.9.0.zip** or its extracted folder.
3. Check **Settings → Extensions** for AutoQuiz. Enable it and open the toolbar button on a web form. Allow access to the form when prompted.

Safari removes temporary extensions when you quit or after 24 hours. Use an HTTPS form for testing. Safari on iPhone and iPad requires a separately packaged app. This release does not include one. [Apple’s testing instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension)

### Firefox for Android

This is a developer test using [Mozilla’s Android setup](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/). Use Firefox 142+ for [Firefox’s data permissions](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/). The test loads the extension into the phone’s main Firefox profile.

1. Follow Mozilla’s guide to set up ADB, remote debugging and a trusted connection to your computer.
2. Extract the extension ZIP on the computer. In the folder containing `manifest.json`, run `npx web-ext run -t firefox-android`. Select the phone and the Firefox package when prompted.
3. Open a web form on the phone and choose **Extensions → AutoQuiz**. Start with **Answer key**. Local and MCP use `127.0.0.1`, which points to the phone itself.

## Try the demo

For Chrome, Chromium, Firefox or Zen, no API key, terminal or model is needed. Use the [extracted project](https://github.com/ncvq/autoquiz/archive/refs/heads/main.zip).

1. In Chromium browsers, open **Extensions → AutoQuiz → Details** and enable **Allow access to file URLs** for this local demo. You can turn it off afterward.
2. Open [examples/demo.html](examples/demo.html) in the browser where you installed AutoQuiz.
3. Select **AutoQuiz → Answer key → JSON file → Choose JSON file**. In the new tab, select [demo.answers.json](examples/demo.answers.json) from the same folder.
4. When the import tab closes, reopen AutoQuiz on the demo and click **Fill unanswered fields**. Check for a hashing explanation, **HTTPS**, **Python** and **Rust**, and **PNG**.

## Choose an answer source

In the development version, a fresh install opens a built-in setup page. Choose an answer source or skip setup to start with JSON. Reopen it with **Setup** in the popup. Updates keep your saved settings. Web chat and JSON require only the extension.

Open the form in a signed-in tab and click **AutoQuiz**. Expand **Advanced settings** for Local and MCP. The packaged 1.9.0 version still shows all four tabs directly.

| Tab | What you need | How to run |
| --- | --- | --- |
| **Local** | [Ollama](https://ollama.com/) running on your computer | Run `ollama pull qwen2.5:3b` once. Start `ollama serve` if needed. Enter the installed model name and click **Fill unanswered fields**. [Fix HTTP 403](#allowing-local-ollama-requests) |
| **Cloud** | A [provider API key](#cloud-providers-and-presets) | Pick the provider and model, paste the matching key, click **Fill unanswered fields** and allow access to that service. |
| **Answer key** | [A JSON file](#fill-with-your-own-answers) | Choose **JSON file**, import your file, reopen the popup and click **Fill unanswered fields**. **Remove** clears the saved copy. |
| **Answer key** | [A web chat](#web-chat) | Choose ChatGPT, Claude or another chat, copy the prompt, paste the reply back and choose **Review answers → Apply answers**. |
| **MCP** | [Antigravity, Cursor and other local clients](#watch-a-local-assistant-fill-a-form), [Codex](#connect-codex), [Claude Desktop](#connect-claude-desktop) or an [experimental web connector](#web-mcp) | Choose the assistant, pair it using the [setup guide](#find-your-mcp-setup), then connect and ask it to fill the form. |

### Detection and notifications in the development version

- **Show unanswered count** in the popup enables automatic detection for the displayed site. Approve access only on sites you trust. Pin the extension to see the number of supported unanswered questions on the current page. Counts refresh on page load, tab activation and after a fill. Revisit the tab after manual edits or late-loading questions. An empty badge can also mean the page could not be scanned. Turn the switch off on the same site to stop detection.
- **Setup → Notify me when a fill finishes** enables browser notifications. Save preferences and allow notifications. A completed run reports the filled and detected counts, even if you closed the popup. Cancelled and failed runs stay silent. Open the popup for details.

**During a fill** you can close the popup and reopen it on the same tab to check progress. **Cancel** stops further updates and keeps completed answers. An update already underway may finish.

**Google Forms** enables **Auto-next** by default. Allow access to `docs.google.com` to follow **Next** or **Susunod** across sections, even when a section has no matches. AutoQuiz stops at validation errors, repeated sections or the final page. Turn Auto-next off to review one section at a time. The 1.9.0 release limits manual web chat to one page. The development version also supports multi-section chat prompts.

### Pause, review and undo in the development version

**Pause** stops the next field, model request or section change. An operation already in progress may finish. Reopen AutoQuiz on the same tab to **Resume** or **Cancel**. Pausing keeps the current run in memory. It cannot survive browser restarts.

**Fill report** lists the number filled in each visited section and explains skipped questions. Actions apply only to the most recently processed section while it is still open.

- **Jump** scrolls to a skipped field. Fill it manually if the key or model supplied no answer.
- **Retry failed answers** retries rejected writes using the same validated answers. It skips fields that changed or succeeded, makes no new AI requests and leaves navigation to you. For a missing or incorrect answer, edit your key or use a fresh prompt and fill the remaining blanks.
- **Undo last fill** restores unchanged native inputs, text areas, selects and supported checkboxes. It leaves edited fields, hosted radios and dropdowns without a reliable reset, and split times with a changed AM/PM setting alone. Review the restored count. Undo cannot recall data already saved by a website.

Before clicking Next, AutoQuiz checks visible required controls, accessible groups and marked Google Forms questions. The site may enforce additional rules. Turn off Auto-next to review and undo each section individually. Reloading or leaving the page can invalidate report actions.

## Fill with your own answers

On the form, open **AutoQuiz → Answer key → JSON file** and click **Export answer key** (**Export blank answer key** in 1.9.0). For Google Forms, the export includes the respondent-visible question definitions for every section, including sections reached by branching. Other sites export the supported controls on the active page. The development version offers optional fields for recognized personal questions such as full name, Gmail address, phone number and student ID. **Download with details** writes your entries into the matching JSON answers. Anyone with the file can read them. Choose **Download blank** before uploading a file to a chat. Unanswered slots stay null. Existing responses, credentials and grading answers are excluded.

Edit the `answer` fields, then import the file using **Choose JSON file** or **Replace JSON file**. Return to the form, reopen AutoQuiz and click **Fill unanswered fields**. Use a string for text, numbers, dates, times and single choices. Use an array of displayed labels for multiple choices. Leave `null` to skip a question. Keep the question text and section numbers in place.

```json
{
  "version": 1,
  "sections": [{"number": 1, "title": ""}],
  "questions": [
    {
      "section": 1,
      "question": "Which protocol encrypts web traffic?",
      "type": "radio",
      "choices": ["HTTP", "HTTPS", "FTP"],
      "multiple": false,
      "answer": "HTTPS"
    }
  ]
}
```

In the development version, use **Edit** beside the saved filename to change the browser copy. Expand a question to change its text answer or select choices. Clear an answer to skip it. For older keys without choice lists, type the exact label, using one line per selection for arrays. Clearing an entry removes it from an older key. The original file on disk stays unchanged.

**Quick Fill · JSON** applies your saved answer key from the popup even when another source is selected. It uses your Auto-next preference and never calls a model. Check the saved file before using it on a different form, especially when it contains personal details.

The extension matches the section and case-insensitive question text in the exported format. If two questions have identical wording in a section, fill them manually. Earlier JSON files keyed by question text still work. The CLI uses question text and skips titles that match multiple questions in an exported file. Existing answers stay in place, and questions missing from the file are skipped. Matching runs locally without a model or API key. Review the filled fields and submit manually when ready.

### Fill options in the development version

- In **Setup → Personal profiles and answer memory**, save a named profile with any combination of full name, email, phone, student ID and section. Select it under **Fill options** each time you open the popup. Check the destination form first. For web chat, select it when you return to review the reply.
- Check **Remember reviewed answers for this form** before applying a web chat review. AutoQuiz saves the reviewed answers locally and skips recognized personal fields. Clear them in Setup.
- Enable **Use saved answers first on this form** to reuse the current JSON key and remembered answers before asking web chat, Local or Cloud for missing answers. This preference lasts for the form in this tab. A selected profile takes priority over matching JSON entries. Quick Fill uses JSON alone.
- **Match minor wording changes** is optional. It handles wording such as “Please enter your city” versus “City” and skips ambiguous matches. Review the results before submitting.
- Local and Cloud group up to five missing questions per request by default. Turn grouping off in **Fill options** if your model struggles with grouped questions. Under **Advanced settings → Local**, use **Detect models** to list installed Ollama models or type a name. A successful listing does not guarantee [permission to generate answers](#allowing-local-ollama-requests).

Profiles, matching and answer memory need only the extension. These settings leave MCP unchanged.

## Web chat

This is the simplest way to use ChatGPT or Claude in a browser. Only the browser extension is needed. No terminal, API key, companion or connector setup is required.

In the development version, follow these steps.

1. Open the form and choose **AutoQuiz → Answer key**. Choose ChatGPT, Claude, Gemini or Other web chat.
2. Review the prompt. On Google Forms, **Auto-next** includes unanswered questions on the current page and supported questions from later sections, including branches you may never reach. Turn it off to share just the current page. Other sites use the current page.
3. Choose **Copy & open** for a listed chat or **Copy prompt** to open your own. If copying fails, press Ctrl+C or ⌘C on the selected prompt. Paste it into a fresh chat and send it.
4. Copy the entire answer block. Reopen AutoQuiz on the same form tab and paste the reply. Review opens automatically on paste. You can also click **Review answers**. Enter or skip recognized personal details. Check the prompt for sensitive information since detection relies on common English labels and field types.
5. Expand any question to edit its answer or clear it. **Ask about missing answers** creates a follow-up for unanswered non-personal questions. Copy it to chat and paste the new reply back. Earlier answers carry over in this tab’s browser session. Re-enter personal details at final review. **Discard follow-up** starts over.
6. Choose **Apply answers**. Allow Google Forms access if requested. AutoQuiz follows the path determined by your answers, preserves existing responses and leaves submission to you. If questions change, copy a fresh prompt. For duplicate labels in the same section, turn off Auto-next and review one page at a time.

In the packaged 1.9.0 version, choose **Copy prompt**, open the chat separately and paste the reply back for review on each page.

The extension never reads your chat. You carry the prompt and reply between tabs. For automatic filling from a link, use the [web connector](#web-mcp).

## Supported extension fields

The extension reads page labels directly. It handles standard text, number, radio, checkbox, select, date and time inputs. It also handles dropdowns with selectable options in the page, radio-based scales and ratings, and labeled rows in accessible and Google Forms grids. Each blank grid row is answered separately using its column labels. For an answer file, name each grid row as `Question / Row label` and use `YYYY-MM-DD` for dates or 24-hour `HH:MM` for times. Google Forms date and time widgets use one answer keyed by the question heading. AutoQuiz scans the current top-level document. Leave file uploads and passwords for manual entry. Embedded frames, image-only prompts and controls that load their choices on demand may be missed. Each supported checkbox question is counted once, with its options grouped together. AutoQuiz checks unanswered questions first, then applies the answers for that page. The final count reports how many detected questions it filled.

For explicit prompts such as “Enter today’s date,” the extension uses the browser’s local date in model modes. Supply personal details, such as your usual study time, in an answer file or enter them manually. AutoQuiz preserves date or time fields you have already started.

### Cloud providers and presets

| Provider | CLI provider | CLI environment variable | Example model ID |
| --- | --- | --- | --- |
| [Groq](https://console.groq.com/docs/responses-api) | `groq` | `GROQ_API_KEY` | `openai/gpt-oss-120b` |
| [Google Gemini](https://ai.google.dev/gemini-api/docs/openai) | `gemini` | `GEMINI_API_KEY` | `gemini-4-hydrogen` |
| [OpenAI](https://developers.openai.com/api/docs/models) | `openai` | `OPENAI_API_KEY` | `gpt-6-luna` |
| [Anthropic (Claude)](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) | `anthropic` | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` |
| [OpenRouter](https://openrouter.ai/docs/guides/features/structured-outputs) | `openrouter` | `OPENROUTER_API_KEY` | `openai/gpt-4.1-mini` |
| [DeepSeek](https://api-docs.deepseek.com/guides/json_mode) | `deepseek` | `DEEPSEEK_API_KEY` | `deepseek-flash` |

Use a model that supports structured JSON output, or JSON mode for DeepSeek. Model access and charges depend on your provider. Each unanswered question makes a separate request with the question text, choices and field constraints. OpenRouter forwards requests to a model provider.

To reuse a setup, enter a preset name and click **Save preset**. Cloud restores the provider, model and key from the last selected preset, including existing Groq presets. Choose **New or one-time key** to start fresh. To edit or remove a saved preset, select it and click **Update** or **Delete**. Saved keys are unencrypted in the local browser profile. Removing the extension can clear presets.

### Allowing local Ollama requests

If Local reports HTTP 403, copy the complete extension origin displayed in the panel. For a systemd installation, run `sudo systemctl edit ollama.service` and add the following lines above the comment divider. Replace the placeholder with the complete origin. If you already set `OLLAMA_ORIGINS`, append the origin to the existing comma-separated list.

```ini
[Service]
Environment="OLLAMA_ORIGINS=moz-extension://YOUR-EXTENSION-UUID"
```

Save, run `sudo systemctl restart ollama.service`, and retry Local. The origin can change when the temporary add-on is reinstalled. [Ollama browser extension guidance](https://docs.ollama.com/faq)

## Assistant guide

### Find your MCP setup

**Upgrading to 1.9.0?** Update the extension and companion together. Restart Codex using the updated project folder, reinstall the Claude Desktop MCPB, or restart the web companion from the updated folder. If you moved the project, rerun Codex setup.

Each bridge accepts one browser at a time. Use **Stop sharing** before switching browsers. After an unexpected closure, allow at least 20 seconds for the previous session to expire. If port 39481 is busy, quit the other desktop client.

If the local connection drops while waiting for commands, AutoQuiz retries after 1, 2, 4 and 8 seconds. Choose **Reconnect now** during the countdown to retry immediately. **Stop sharing** cancels retries. Interrupted fills stop and keep answers already applied. Check the form before requesting another fill. If retries fail, reconnect from the popup.

For **Claude Desktop**, open [AutoQuiz-1.9.0.mcpb](releases/AutoQuiz-1.9.0.mcpb) in the extracted project’s `releases/` folder and [follow the desktop instructions](#connect-claude-desktop). You can skip the terminal.

For **all other MCP clients**, install [Node.js](https://nodejs.org/) 22.12 or newer. Codex and Claude Code require their respective CLIs. For Antigravity, Cursor and other desktop clients, see [local setup](#watch-a-local-assistant-fill-a-form).

1. Download the [repository ZIP](https://github.com/ncvq/autoquiz/archive/refs/heads/main.zip) once. Extract it into **Downloads**. Look for **autoquiz-main** and check that it contains `package.json`, `tools/web-companion.js` and `tools/setup-codex.js`. Keep this folder.
2. Open **AutoQuiz → MCP**, choose your assistant and click **Copy**. The command starts with `cd`, which opens the AutoQuiz folder for you.
3. Open the terminal using the steps for your computer, paste the command and press **Enter**.

| Computer | Open the terminal | Paste |
| --- | --- | --- |
| Windows | Press the Windows key, type **PowerShell** and press Enter. | Ctrl+V |
| Mac | Press Command+Space, type **Terminal** and press Return. | Command+V |
| Linux | Open the applications menu, search for **Terminal** and open it. | Ctrl+Shift+V |

4. Copy the line under **AUTOQUIZ PRIVATE PAIRING CODE**. Reopen **AutoQuiz → MCP** and paste it in **Private pairing code**. Keep the code out of chat. For web assistants keep the terminal open. For Codex restart Codex after setup.

**Different folder or “path not found”?** This can happen if extraction created two nested `autoquiz-main` folders. In **MCP**, expand **Different folder or “path not found”?** and copy the shorter command. Find the folder containing `package.json`.

- **Windows** — Open that folder in File Explorer. Click the address bar, type `powershell` and press Enter. Paste the shorter command and press Enter.
- **Mac or Linux** — Open Terminal. Type `cd` followed by a space. Drag the folder from your file manager into Terminal and press Enter. Paste the shorter command and press Enter.

If you prefer a graphical launcher, open [AutoQuiz Setup.pyw](tools/AutoQuiz%20Setup.pyw) with Python 3 and Tk.

### Web MCP

This experimental connector runs on your computer. It uses a temporary public HTTPS endpoint and OAuth. No AutoQuiz account or hosted AutoQuiz backend is required. You need Node.js 22.12+ and permission to add custom connectors in the AI service. Only use forms you have permission to share.

**Graphical start from source.** With Python 3, Tk and Node.js installed, open **tools/AutoQuiz Setup.pyw**, select **Start web companion**, and click **Copy private code**. Keep the window open. Choose **MCP → Claude Web** or **ChatGPT Web** in the extension and skip to step 2.

1. Choose **MCP → Claude Web** or **ChatGPT Web** and [follow the terminal steps](#find-your-mcp-setup). Keep the terminal open. Each launch creates a new private pairing code. If entering the command yourself, use the line for your computer.

   Windows PowerShell

   ```powershell
   cd "$HOME/Downloads/autoquiz-main"; if ($?) { node tools/web-companion.js }
   ```

   Mac or Linux

   ```sh
   cd "$HOME/Downloads/autoquiz-main" && node tools/web-companion.js
   ```

2. Paste the private pairing code into AutoQuiz. Click **Start web connection**. This lets the paired assistant read and fill Google Forms links without per-section review. The companion downloads the pinned cloudflared release from GitHub on first use and verifies its checksum. Supported builds include Linux and macOS x64/arm64 and Windows x64.
3. Wait for **Copy URL**. The companion first checks public OAuth discovery. Use the URL only in your personal connector configuration. Keep AutoQuiz open or reopen it for sign-in.
   - [Claude Web](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) — **Customize → Connectors → Add → Custom → Web**. Name it AutoQuiz. Paste the URL, choose OAuth, automatic client registration (DCR) and sign in now.
   - [ChatGPT Web](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) — in an eligible workspace with custom MCP creation enabled, create a private MCP plugin using the HTTPS URL and OAuth. Do not publish this personal connection to the workspace.
4. Check that the AutoQuiz authorization page has exactly the hostname displayed in the extension. Click **Copy one-time sign-in code** in AutoQuiz and enter it on that page. Never paste either code into chat. Enable AutoQuiz in your chat and ask “Use AutoQuiz to answer this form: [Google Forms link]”.
5. Check the new browser tab. Final submission stays manual. **Stop sharing** closes the public endpoint. Ctrl+C quits the companion.

[Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) are for testing. Each restart creates a new hostname. Remove the old connector and register the new URL. The companion retries startup and cloudflared handles temporary transport interruptions. Sign in within 15 minutes. Access expires after one hour or when the browser bridge is lost for over a minute. Availability and tool confirmations also depend on the AI host. A failed reachability check means there is no usable connector URL.

**Existing HTTPS tunnel.** If the temporary hostname fails, you can instead point a dedicated HTTPS origin you control at `http://127.0.0.1:39483`. Preserve its Host header, forward all routes, disable caching and request logging, and pass `--public-url https://your-host.example` after `node tools/web-companion.js`. This skips cloudflared. Your tunnel must already be running. Only expose port 39483 in this mode. Never expose the extension pairing port. Stopping AutoQuiz closes the local endpoint. Stop the external tunnel separately.

**For developers.** Run `node tools/web-companion.js` from source. The remote server uses JSON responses over Streamable HTTP and supports only status, Google Forms scans and validated answers tied to a single scan. CLI browsing and provider credentials stay outside the web connector.

### Monitor an MCP session

**Bridge connected** means AutoQuiz can reach the local companion. For web sessions, wait for **Assistant connected** after signing in. The popup shows the remaining authorization time. Expand **Connection details** to check the browser, local address and time since the last bridge response. An idle poll can take 25 seconds.

Open **MCP** from any tab to see the shared form. The progress bar counts questions checked in the current section. The fill count tracks answers actually applied across sections visited so far. A question can be checked and left blank. Link mode also shows the section count when available.

**Cancel fill** stops the current job and keeps the connection open. Return to the shared tab to approve or decline pending answers. **Stop sharing** ends the connection and cancels pending work. Review any answers already filled before submitting.

### Local MCP

Install the browser extension above and follow the setup for [Claude Desktop](#connect-claude-desktop) or [Codex](#connect-codex). You need only one local client running on port 39481. In the extension, pick **MCP**, choose your client and paste the private pairing code. Keep it out of chats and screenshots.

**Google Forms links** enables automatic filling for this connection. Click **Connect for automatic filling** and allow access to Google Forms. Ask the paired assistant:

> Use AutoQuiz to answer this form: [Google Forms respondent link]

The assistant calls `autoquiz_scan` with the link, answers the questions and sends `autoquiz_fill` the scan ID and completed version 1 template. AutoQuiz opens the link in a new browser tab, checks the form again, fills supported unanswered fields and follows Next automatically. The final page stays open for manual submission. A short `forms.gle` link must resolve to a respondent page. Sign in first for restricted forms. Host tool permissions and website validation can still interrupt a run.

While connected, the assistant can open and fill Google Forms links without another popup confirmation. Choose **Stop sharing** to end access. When you prefer to approve each section, open the form yourself and select **This tab → Share this form**. Ask the assistant to fill your shared tab without a URL. Review each pending section when the toolbar shows **!**.

### Connect Claude Desktop

Open **AutoQuiz-1.9.0.mcpb** in Claude Desktop. In the AutoQuiz popup choose **MCP → Claude Desktop → Copy new pairing code**. Paste the same code into the Claude Desktop extension setting and the AutoQuiz popup. Enable the companion and choose your access mode.

### Connect Codex

Choose **MCP → Codex** and [follow the terminal steps](#find-your-mcp-setup) once. If entering the command yourself, use the line for your computer.

Windows PowerShell

```powershell
cd "$HOME/Downloads/autoquiz-main"; if ($?) { node tools/setup-codex.js }
```

Mac or Linux

```sh
cd "$HOME/Downloads/autoquiz-main" && node tools/setup-codex.js
```

Setup registers this folder’s `mcp.js` in Codex. Keep the folder in place. Restart Codex and paste the highlighted code into AutoQuiz. To reconnect, reuse the code in `~/.autoquiz/pairing-code`. Running setup again displays the same code. To remove the connection, stop sharing and run `codex mcp remove autoquiz`.

**Graphical alternative.** From the project source folder, open **tools/AutoQuiz Setup.pyw** with Python 3 and Tk. Choose **Set up Codex** and **Copy private code**. Keep the extracted folder in place for this option.

### Watch a local assistant fill a form

Run the assistant and browser on the same computer. Use the local agent or editor session so the server can reach your browser. A cloud worker, SSH host or isolated container has its own loopback address.

1. In **AutoQuiz → MCP**, select your assistant and run the copied command from [the setup guide](#find-your-mcp-setup). The commands below assume you are already in the extracted AutoQuiz folder.
2. Follow the setup output and enable **autoquiz** in the client. If a settings file already exists, setup leaves it untouched. Merge just the printed **autoquiz** entry into the existing group. Keep the folder in place.
3. Paste the complete private pairing code, including the port and dot, into **AutoQuiz → MCP**. Never paste it into chat. Grant the extension local access.
4. Choose **Google Forms links** to let the assistant open a respondent link and fill it automatically, or **This tab** to approve answers in the popup before each section. Keep your form tab visible. AutoQuiz scrolls each confirmed answer into view and pauses briefly. Background tabs skip the scrolling and pause.
5. Ask the assistant to use AutoQuiz. Review the result yourself. Only you submit the form.

| Client | Setup command | Where to enable it |
| --- | --- | --- |
| [Google Antigravity](https://antigravity.google/docs/mcp/) | `node tools/setup-mcp.js antigravity` | App, IDE or CLI user config at `~/.gemini/config/mcp_config.json`. Check MCP Servers or run `agy mcp list`. |
| [Cursor](https://cursor.com/docs/context/mcp) | `node tools/setup-mcp.js cursor` | Global `~/.cursor/mcp.json`. Check MCP settings in the local editor. |
| [VS Code](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) | `node tools/setup-mcp.js vscode` | Add the printed entry to `servers` in the editor's user MCP configuration. Start the server in VS Code. |
| Claude Code | `node tools/setup-mcp.js claude-code` | Registers in user scope through the Claude CLI. Check with `claude mcp get autoquiz`. |
| Other local stdio client | `node tools/setup-mcp.js other` | Use the printed `mcpServers` configuration or copy its executable and argument list into your client's local server settings. |

Try this request in shared-tab mode.

> Use AutoQuiz to scan my shared browser tab, propose answers, and wait for my approval. Check the fill status afterward. Leave submission to me.

These profiles use different ports (39484–39488) and separate private files under `~/.autoquiz/`. Only one assistant at a time shares the extension. Choose **Stop sharing** before switching. Removing the **autoquiz** entry in the client stops it launching the server. The integration uses form controls in the shared browser and grants no screen capture or general desktop access.

### Other local clients

For advanced setups with the optional separate Chromium driver, configure your client to launch `node /absolute/path/to/mcp.js --pair-file /absolute/path/to/private-code-file --bridge-port 39481`. Use a private text file with a long random code. Alternatively set `AUTOQUIZ_MCP_TOKEN` in the server environment. Change the port under **Advanced settings** if needed. The HTTP address is only for extension pairing. The client communicates over stdio. Use `--no-bridge` for CLI-only operation. The protocol uses `firefox` for the connected extension on every browser, including Chromium.

- `autoquiz_status` reports connection, shared tab and latest MCP job status under `firefox.tab.status`, plus Chromium status.
- `autoquiz_scan` reads unanswered questions. With `target: "firefox"`, set `exportAll: true` for all Google Forms sections.
- `autoquiz_fill` accepts an answers object or model settings. Automatic link mode requires supplied answers and a single-use scan ID. For long jobs check status until the job finishes. Shared-tab mode asks for review, with separate permission for model requests.
- With `target: "cli"`, supply a form URL for a separate Chromium session. This path applies validated answers immediately without the shared-tab review step. Only configure trusted clients. Browser and OCR prerequisites are listed under [Command line](#command-line).

## Command line

The optional CLI opens a fresh Chromium session and uses Tesseract for OCR. Ollama is its default provider.

Install Node.js 22+ and Tesseract with the English language pack. In this directory, install the Node dependencies and Chromium.

```sh
npm ci
npx playwright install chromium
```

Run the demo with the included answer file from a Mac or Linux shell.

```sh
npm start -- "file://$(pwd)/examples/demo.html" --answers ./examples/demo.answers.json
```

In Windows PowerShell, use the following command.

```powershell
npm start -- ([uri](Resolve-Path ./examples/demo.html).Path).AbsoluteUri --answers ./examples/demo.answers.json
```

For local model answers, install Ollama and start it with `ollama serve` if it is not already running. In another terminal, pull a model and open the included sample form.

```sh
ollama pull qwen2.5:3b
npm start -- "file://$(pwd)/examples/demo.html" --model qwen2.5:3b
```

For cloud answers, use a provider and environment variable from the [table above](#cloud-providers-and-presets). For example, set `OPENAI_API_KEY` in your shell and choose an OpenAI model that supports Structured Outputs, such as `gpt-6.2-sol`. AutoQuiz sends the OCR question text, available choices, and field constraints to OpenAI. Screenshots and existing answers stay in the browser or local process. [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart)

```sh
npm start -- "file://$(pwd)/examples/demo.html" --provider openai --model gpt-6.2-sol
```

Groq also supports cloud answers and offers a free tier for `openai/gpt-oss-120b`. Set `GROQ_API_KEY` in your shell to use it. [Groq free-tier limits](https://console.groq.com/docs/rate-limits)

```sh
npm start -- "file://$(pwd)/examples/demo.html" --provider groq --model openai/gpt-oss-120b
```

Replace the URL with a web form. Use `--wait` to sign in or navigate before the scan begins, `--form '#questionnaire'` when the page contains several forms, and `--language eng+tgl` if both Tesseract language packs are installed. Use `--endpoint http://127.0.0.1:11434` to point to an Ollama-compatible server that supports JSON schemas in `/api/generate`. Chrome runs in a fresh session. To use an existing Chromium installation, set `FORM_SIFT_CHROMIUM` to its executable path.

## CLI form support

The tool works on an HTML form in the main browser document. Use text inputs, text areas, number fields, selects, or labeled radio and checkbox groups with a fieldset legend. A CSS selector can also identify a form container. The tool uses markup to match questions to controls and read the available choices. Model mode reads question text from screenshots. Answer-file mode checks the rendered label text for a match first and uses OCR when needed.

Field types such as passwords, file uploads, custom widgets, and controls in embedded frames are outside the supported set. Blank or unreadable questions and model abstentions are reported as skipped. Model answers are drafts. Accuracy depends on the OCR and the selected model.

## Project layout

Run commands from the project root. Keep `mcp.js` here so existing MCP clients can still launch the server.

| Folder | Contents |
| --- | --- |
| [src/](src/) | [Browser extension](src/extension/), [command line](src/cli/) and [MCP server](src/mcp/) |
| [tools/](tools/) | Codex setup, web companion, desktop launcher and packaging script |
| [examples/](examples/) | Demo form and answer key |
| [releases/](releases/) | Browser ZIP, Claude Desktop companion and release notes |
| [tests/](tests/) | Automated tests |
| [docs/](docs/) | Privacy policy and browser submission materials |

## Verify

Run `tools/package.sh` with Node.js, npm, zip and unzip available to rebuild the shared browser ZIP and Claude Desktop MCPB. The script checks archive integrity and prunes older releases. Keep both files in `releases/`. For GitHub Releases, attach both files and use [the release notes](releases/RELEASE.md) to guide users to the right download.

Run `npm test` after installing the CLI prerequisites and unzip. The Chromium extension test loads the packaged build, imports the demo answer key and checks all four fields. The tests use real Chromium and OCR to check offline answer-file filling and autofill with mocked Ollama and cloud responses. Popup tests check provider permissions, preset compatibility and key isolation. They cover lazy-loaded questions, answer validation, skipped answers, and the final scroll position.

## License

[MIT](LICENSE)
