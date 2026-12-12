# AutoQuiz Firefox extension privacy policy

Effective December 12, 2026 · Version 1.1.7

AutoQuiz fills forms when you click **Fill unanswered fields**. The developer operates no service that receives your form contents, credentials or usage statistics. The extension contains no ads, analytics or tracking.

## What the extension reads

The popup checks the active tab’s address to identify Google Forms. During a fill, AutoQuiz reads supported fields, labels, choices, constraints and current values to identify unanswered questions. It checks the form and section during Google Forms navigation. The selected answer source determines what leaves your browser.

- **Answer key** reads your selected JSON file in the browser. AutoQuiz sends neither the file nor its contents to a model. Matching answers are written into the form.
- **Local** sends question text, choices and field constraints to Ollama at 127.0.0.1 on port 11434 with your chosen model name. For on-device processing, choose a downloaded model and check your Ollama configuration. AutoQuiz does not control whether your Ollama installation uses remote services.
- **Cloud** sends the same question information to Groq at https://api.groq.com/openai/v1/responses over HTTPS. Your Groq API key authenticates each request. Groq receives your network address and processes the requests to generate answers. AutoQuiz requests store=false. Groq controls its own processing and retention under its [privacy policy](https://groq.com/privacy-policy/). Questions and options may themselves contain sensitive information. Use Cloud only for content you are permitted to share.

AutoQuiz does not include the page address, screenshots, cookies or your other filled responses as separate model inputs. The form website can read answers as they are entered and may save drafts or receive data when you advance. Auto-next follows supported Google Forms sections using the same answer source until it stops. Clear Auto-next to review each section first. You control final submission.

## Storage and controls

AutoQuiz keeps the active fill in memory and retains the latest progress or error message for the tab until another run, tab closure or background restart. Closing the popup does not cancel a fill. AutoQuiz does not maintain a form history or save answer files. A one-time key is used in memory. **Save** stores the named key unencrypted in local extension storage along with preset selection information. Anyone with access to that profile may be able to read saved keys.

To remove a preset, select it under Cloud and click **Delete**. Deleting a preset does not revoke the key at Groq. You can revoke optional site and data permissions in Firefox under about:addons, AutoQuiz, Permissions and data. Deleting a preset or revoking permissions cannot recall information already sent to a service or form.

For questions, contact the maintainer through [AutoQuiz issues](https://github.com/ncvq/autoquiz/issues). Issues are public. Never include keys, private links or form responses.
