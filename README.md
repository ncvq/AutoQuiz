# AutoQuiz

AutoQuiz fills supported browser forms using a local answer file, Ollama, or a cloud model. It includes a Firefox extension and a Chromium command-line tool. Review your answers before submitting.

## Try AutoQuiz in Firefox or Zen

Use Firefox 140+ or a compatible Zen version. The extension runs directly in your browser. No Node.js, npm or build step is needed.

1. Download [the source ZIP](https://github.com/ncvq/autoquiz/archive/refs/heads/main.zip) and extract it. If you already have a packaged extension such as `AutoQuiz-1.1.7.zip`, keep it zipped.
2. Paste `about:debugging#/runtime/this-firefox` into the address bar.
3. Click **Load Temporary Add-on**. For the extracted source, select `autoquiz-main/firefox/manifest.json`. For a packaged extension, select the ZIP itself.
4. Open a form, select **AutoQuiz** from the Extensions menu, choose an answer source and click **Fill unanswered fields**. Review the results before submitting.

Firefox removes temporary extensions on restart. Repeat steps 2 and 3 with the same files to load AutoQuiz again. [Mozilla loading instructions](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

**Try it without an API key or model.** In the extracted source, open `demo.html` in Firefox. Choose **Answer key**, select `demo.answers.json` and click **Fill unanswered fields**. Check that the four questions are filled.

## Firefox extension settings

[Extension privacy policy](PRIVACY.md)

Open your form in a signed-in tab and click **AutoQuiz** in the Extensions menu. The toolbar popup targets the current tab. You can close the popup while a fill is running and reopen it to check progress. Choose a source and click **Fill unanswered fields**. Review and submit on the original page. On Google Forms respondent pages, **Auto-next** is enabled by default. Allow access to docs.google.com when prompted so AutoQuiz can follow the form across page loads. It clicks **Next** or **Susunod** and continues with the same source, including sections with no matching answers. It stops at validation errors, repeated sections, or the final page. Submission is manual. Uncheck Auto-next to review each section before advancing.

- **Local** uses an installed Ollama model on `127.0.0.1:11434`. The initial model is `qwen2.5:3b`.
- **Cloud** uses a [Groq API key](https://console.groq.com/keys) and GPT-OSS 120B. For a one-time key, paste it and fill. To reuse a key, enter a preset name and click **Save**. Cloud restores the last selected preset. Use **New or one-time key** to add another, or select an existing preset to update or delete it. Firefox stores saved keys unencrypted in the local extension profile. Removing the extension can clear presets. Model modes send question text, options and field constraints to the selected service.
- **Answer key** reads the [JSON format below](#fill-with-your-own-answers) locally. Try [demo.answers.json](demo.answers.json) with the sample form.

The extension reads page labels directly. It handles standard text, number, radio, checkbox and select fields and some accessible custom choices. It scans the current top-level document. Embedded frames, grids, custom dropdowns, image-only prompts and fields that load later may be missed. The count covers detected unanswered questions.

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

For cloud answers, set `OPENAI_API_KEY` in your shell and choose an OpenAI model that supports Structured Outputs, such as `gpt-6.2-sol`. AutoQuiz sends the OCR question text, available choices, and field constraints to OpenAI. Screenshots and existing answers stay in the browser or local process. [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart)

```sh
npm start -- "file://$(pwd)/demo.html" --provider openai --model gpt-6.2-sol
```

Groq also supports cloud answers and offers a free tier for `openai/gpt-oss-120b`. Set `GROQ_API_KEY` in your shell to use it. [Groq free-tier limits](https://console.groq.com/docs/rate-limits)

```sh
npm start -- "file://$(pwd)/demo.html" --provider groq --model openai/gpt-oss-120b
```

Replace the URL with a web form. Use `--wait` to sign in or navigate before the scan begins, `--form '#questionnaire'` when the page contains several forms, and `--language eng+tgl` if both Tesseract language packs are installed. Use `--endpoint http://127.0.0.1:11434` to point to an Ollama-compatible server that supports JSON schemas in `/api/generate`. Chrome runs in a fresh session. To use an existing Chromium installation, set `FORM_SIFT_CHROMIUM` to its executable path.

## Fill with your own answers

Save a JSON object with the form's question text as keys. Use strings for text, numbers, and single choices. Use arrays of the displayed option labels for checklists and other fields that allow multiple choices.

```json
{
  "Why is hashing different from encryption?": "Hashing produces a digest. Encryption can be reversed with the appropriate key.",
  "Which protocol encrypts web traffic?": "HTTPS",
  "Which of these are programming languages?": ["Python", "Rust"],
  "Which format stores an image?": "PNG"
}
```

```sh
npm start -- "file://$(pwd)/demo.html" --answers ./answers.json --wait
```

AutoQuiz matches the question wording and option labels while ignoring case and whitespace differences. It also ignores a leading question number such as `2.`. Existing answers stay in place, and questions missing from the file are skipped. Matching runs locally without a model or API key. Review the filled fields in Chromium and submit manually when ready.

## Form support

The tool works on an HTML form in the main browser document. Use text inputs, text areas, number fields, selects, or labeled radio and checkbox groups with a fieldset legend. A CSS selector can also identify a form container. The tool uses markup to match questions to controls and read the available choices. Model mode reads question text from screenshots. Answer-file mode checks the rendered label text for a match first and uses OCR when needed.

Field types such as passwords, file uploads, custom widgets, and controls in embedded frames are outside the supported set. Blank or unreadable questions and model abstentions are reported as skipped. Model answers are drafts. Accuracy depends on the OCR and the selected model.

## Verify

Run `npm test` after installing Chromium and Tesseract. The tests use real Chromium and OCR to check offline answer-file filling and autofill with mocked Ollama, OpenAI, and Groq responses. They cover lazy-loaded questions, answer validation, skipped answers, and the final scroll position.

## License

[MIT](LICENSE)
