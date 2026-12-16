# AutoQuiz

AutoQuiz fills supported browser forms using a local answer file, Ollama, a cloud model or a connected MCP assistant. It includes a Firefox extension and a Chromium command-line tool. Review your answers before submitting.

## Try AutoQuiz in Firefox or Zen

Use Firefox 140+ or a compatible Zen version. The extension runs directly in your browser. Only the optional [local MCP connection](#local-mcp) needs a separate Node.js process.

1. Download [the source ZIP](https://github.com/ncvq/autoquiz/archive/refs/heads/main.zip) and extract it. If you already have a packaged extension such as `AutoQuiz-1.2.6.zip`, keep it zipped.
2. Paste `about:debugging#/runtime/this-firefox` into the address bar.
3. Click **Load Temporary Add-on**. For the extracted source, select `autoquiz-main/firefox/manifest.json`. For a packaged extension, select the ZIP itself.
4. Open a form, select **AutoQuiz** from the Extensions menu, choose Local, Cloud or Answer key and click **Fill unanswered fields**. Review the results before submitting.

Firefox removes temporary extensions on restart. Repeat steps 2 and 3 with the same files to load AutoQuiz again. [Mozilla loading instructions](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

**Try it without an API key or model.** In the extracted source, open `demo.html` in Firefox. In **Answer key**, click **Choose JSON file** and select `demo.answers.json` in the tab that opens. Reopen AutoQuiz and click **Fill unanswered fields**. Check that the four questions are filled.

## Firefox extension settings

[Extension privacy policy](PRIVACY.md)

Open your form in a signed-in tab and click **AutoQuiz** in the Extensions menu. The toolbar popup targets the current tab. You can close the popup while a fill is running and reopen it to check progress or click **Cancel**. Cancellation stops the run and keeps answers already entered. A field update or page transition already underway may finish. Choose a source and click **Fill unanswered fields**. Review and submit on the original page. On Google Forms respondent pages, **Auto-next** is enabled by default. Allow access to docs.google.com when prompted so AutoQuiz can follow the form across page loads. It clicks **Next** or **Susunod** and continues with the same source, including sections with no matching answers. It stops at validation errors, repeated sections, or the final page. Submission is manual. Uncheck Auto-next to review each section before advancing.

- **Local** uses an installed Ollama model on `127.0.0.1:11434`. The initial model is `qwen2.5:3b`.
- **Cloud** lets you choose a provider and model. Paste the matching API key and click **Fill unanswered fields** to use it once. Choose **Other model…** to enter a compatible model ID. Switching providers clears the key field. Firefox requests access to the selected service when you fill.
- **MCP** shares one form with a local AI assistant. Follow [Local MCP](#local-mcp) to set it up.
- **Answer key** exports a blank JSON template and imports the completed file in a separate tab. The tab closes after a successful import. Reopen AutoQuiz to see the saved filename. The browser profile keeps one answer key until you click **Remove** or import a replacement. Try [demo.answers.json](demo.answers.json) with the sample form.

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

To reuse a setup in Firefox, enter a preset name and click **Save preset**. Cloud restores the provider, model and key from the last selected preset, including existing Groq presets. Choose **New or one-time key** to start fresh. To edit or remove a saved preset, select it and click **Update** or **Delete**. Saved keys are unencrypted in the local browser profile. Removing the extension can clear presets.

### Allowing local Ollama requests

If Local reports HTTP 403, copy the `moz-extension://…` origin displayed in the panel. For a systemd installation, run `sudo systemctl edit ollama.service` and add the following lines above the comment divider. Replace the placeholder with the complete origin. If you already set `OLLAMA_ORIGINS`, append the origin to the existing comma-separated list.

```ini
[Service]
Environment="OLLAMA_ORIGINS=moz-extension://YOUR-EXTENSION-UUID"
```

Save, run `sudo systemctl restart ollama.service`, and retry Local. The origin can change when the temporary add-on is reinstalled. [Ollama browser extension guidance](https://docs.ollama.com/faq)

## Command line

The original CLI opens a fresh Chromium session and uses Tesseract for OCR. Ollama is its default provider.

Install Node.js 22+ and Tesseract with the English language pack. In this directory, install the Node dependencies and Chromium.

```sh
npm ci
npx playwright install chromium
```

For local answers, install Ollama and start it with `ollama serve` if it is not already running. In another terminal, pull a model and open the included sample form.

```sh
ollama pull qwen2.5:3b
npm start -- "file://$(pwd)/demo.html" --model qwen2.5:3b
```

For cloud answers, use a provider and environment variable from the [table above](#cloud-providers-and-presets). For example, set `OPENAI_API_KEY` in your shell and choose an OpenAI model that supports Structured Outputs, such as `gpt-6.2-sol`. AutoQuiz sends the OCR question text, available choices, and field constraints to OpenAI. Screenshots and existing answers stay in the browser or local process. [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart)

```sh
npm start -- "file://$(pwd)/demo.html" --provider openai --model gpt-6.2-sol
```

Groq also supports cloud answers and offers a free tier for `openai/gpt-oss-120b`. Set `GROQ_API_KEY` in your shell to use it. [Groq free-tier limits](https://console.groq.com/docs/rate-limits)

```sh
npm start -- "file://$(pwd)/demo.html" --provider groq --model openai/gpt-oss-120b
```

Replace the URL with a web form. Use `--wait` to sign in or navigate before the scan begins, `--form '#questionnaire'` when the page contains several forms, and `--language eng+tgl` if both Tesseract language packs are installed. Use `--endpoint http://127.0.0.1:11434` to point to an Ollama-compatible server that supports JSON schemas in `/api/generate`. Chrome runs in a fresh session. To use an existing Chromium installation, set `FORM_SIFT_CHROMIUM` to its executable path.

## Local MCP

Use the current source checkout for both the server and extension. Older extension ZIPs lack the MCP tab. The assistant must support local stdio MCP servers. A browser chat cannot connect directly to the extension's localhost address.

### Connect Codex

1. Install Node.js 22.12+ and the Codex CLI. In the extracted project folder run `npm ci`, then `npm run setup:codex`. This registers the server named `autoquiz` in Codex and prints your private code. Keep the folder in place.
2. Restart Codex. It starts the server automatically. Use one Codex session at a time on port 39481. Running a second server can pair the wrong session.
3. Open the HTTP or HTTPS form in Firefox or Zen. Choose **AutoQuiz → MCP**, paste the private code, set **Auto-next** if desired, and click **Share this form**. Keep the code out of chats and screenshots.
4. Ask Codex, “Use AutoQuiz to scan my shared Firefox form. Propose answers, leave uncertain fields blank and tell me when to review.”
5. When the toolbar shows **!**, reopen AutoQuiz on the shared tab. Check each proposed answer and approve or decline. Each review expires after five minutes. With Auto-next, review each section before continuing. Submission is always manual.
6. Check the popup for the fill count or ask the assistant to check status. Click **Stop sharing** when finished. Switching tabs never redirects a fill.

The setup command reuses the code in `~/.autoquiz/pairing-code`. Run setup again to display it. To unpair, stop sharing, run `codex mcp remove autoquiz`, close the server and delete that file. A new setup generates a fresh code. If pairing fails, check `codex mcp list`, restart Codex and check whether another process owns port 39481.

### Other local clients

Configure your client to launch `node /absolute/path/to/mcp.js --pair-file /absolute/path/to/private-code-file --bridge-port 39481`. Use a private text file with a long random code. Alternatively set `AUTOQUIZ_MCP_TOKEN` in the server environment. Change the port under **Advanced settings** if needed. The HTTP address is only for extension pairing. The client communicates over stdio. Use `--no-bridge` for Chromium alone.

- `autoquiz_status` reports connection, shared tab and latest MCP job status under `firefox.tab.status`, plus Chromium status.
- `autoquiz_scan` reads unanswered questions. With `target: "firefox"`, set `exportAll: true` for all Google Forms sections.
- `autoquiz_fill` accepts an answers object or model settings. Firefox returns a pending acknowledgement. Check status after approval for counts. Model requests require separate consent. Auto-next requires both popup permission and `autoNext: true`.
- With `target: "cli"`, supply a form URL for a separate Chromium session. This path applies validated answers immediately without the Firefox review step. Only configure trusted clients. Browser and OCR prerequisites are listed under [Command line](#command-line).

## Fill with your own answers

In Firefox or Zen, open **Answer key** and click **Export blank answer key**. For Google Forms, the export includes the respondent-visible question definitions for every section, including sections reached by branching. Other sites export the supported controls on the active page. The file contains question text, choices and blank answer slots. Existing responses, credentials and grading answers are excluded.

Edit the `answer` fields, then import the file using **Choose JSON file** or **Replace JSON file**. Use a string for text, numbers, dates, times and single choices. Use an array of displayed labels for multiple choices. Leave `null` to skip a question. Keep the question text and section numbers in place.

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

```sh
npm start -- "file://$(pwd)/demo.html" --answers ./answers.json --wait
```

The extension matches the section and case-insensitive question text in the exported format. If two questions have identical wording in a section, fill them manually. Earlier JSON files keyed by question text still work. The CLI uses question text and skips titles that match multiple questions in an exported file. Existing answers stay in place, and questions missing from the file are skipped. Matching runs locally without a model or API key. Review the filled fields in Chromium and submit manually when ready.

## Form support

The tool works on an HTML form in the main browser document. Use text inputs, text areas, number fields, selects, or labeled radio and checkbox groups with a fieldset legend. A CSS selector can also identify a form container. The tool uses markup to match questions to controls and read the available choices. Model mode reads question text from screenshots. Answer-file mode checks the rendered label text for a match first and uses OCR when needed.

Field types such as passwords, file uploads, custom widgets, and controls in embedded frames are outside the supported set. Blank or unreadable questions and model abstentions are reported as skipped. Model answers are drafts. Accuracy depends on the OCR and the selected model.

## Verify

Run `npm test` after installing Chromium and Tesseract. The tests use real Chromium and OCR to check offline answer-file filling and autofill with mocked Ollama and cloud responses. Popup tests check provider permissions, preset compatibility and key isolation. They cover lazy-loaded questions, answer validation, skipped answers, and the final scroll position.

## License

[MIT](LICENSE)
