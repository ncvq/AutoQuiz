# AutoQuiz browser extension privacy policy

Effective December 17, 2026 · Version 1.9.0

AutoQuiz fills forms when you click **Fill unanswered fields** or approve a web chat or shared-tab fill. In automatic MCP mode the connected assistant can initiate fills. The developer operates no service that receives your form contents, credentials or usage statistics. The extension contains no ads, analytics or tracking.

## What the extension reads

MCP setup runs from the extracted AutoQuiz folder. The extension does not request downloads access or read download history. Keep the private pairing code out of chat, screenshots and terminal recordings.

The popup checks the active tab’s address to identify Google Forms. During a fill, AutoQuiz reads supported fields, labels, choices, constraints and current values to identify unanswered questions. It checks the form and section during Google Forms navigation. The selected answer source determines what leaves your browser.

- **Answer key** reads your selected JSON file in the browser. AutoQuiz sends neither the file nor its contents to a model. Matching answers are written into the form.
- **Local** sends question text, choices and field constraints to Ollama at 127.0.0.1 on port 11434 with your chosen model name. For on-device processing, choose a downloaded model and check your Ollama configuration. AutoQuiz does not control whether your Ollama installation uses remote services.
- **Cloud** sends the question text, choices, field constraints, selected model ID and API key over HTTPS to the selected service. The service sees your network address. OpenRouter also forwards the model request to a model provider. AutoQuiz requests `store=false` for Groq and OpenAI. Processing and retention depend on the service. Questions and options may contain sensitive information. Use Cloud only for content you are permitted to share.
- **Answer key → Web chat** uses clipboard write permission to copy unanswered questions, choices, field constraints and a reference derived from the tab, address and question list to your clipboard. Opening a chat does not send the prompt. When you paste and send it, that chat service receives its contents. The extension remembers your chat selection locally. It does not read chat history or save pasted replies as answer keys. Copied data may remain in your clipboard history.
- **MCP** connects to a local process on `127.0.0.1`. The connected assistant can read the shared tab title, URL, questions, choices, constraints, Google Forms sections and fill status. The assistant may send this data to its own cloud provider. This tab mode asks for approval before each section. Google Forms links mode lets the assistant open, read and fill Google Forms in new tabs without per-section confirmation, using your signed-in browser session. Submission stays manual. Choose **Stop sharing** to disconnect and cancel pending work. The extension keeps the pairing code in memory. Claude Desktop manages its pairing code as a sensitive extension setting. The optional Codex setup stores a reusable code in `~/.autoquiz/pairing-code` on your computer. Other local client setups store separate codes in `~/.autoquiz/pairing-<client>`. Their configurations reference these files by path. Watching a fill scrolls the visible form without recording or streaming your screen.

- **MCP → Claude Web or ChatGPT Web** starts a public endpoint only when you start the web connection. The default companion downloads cloudflared from GitHub and uses Cloudflare Quick Tunnels. GitHub sees download requests. The tunnel provider terminates HTTPS and can process connector traffic including OAuth data, question text, choices, answers, URLs and fill results. The AI host receives form contents and may retain them under its own policies. Do not connect sensitive forms. Use a personal connector only. Anyone authorized through it can request Google Forms scans and fills until you stop sharing or the session expires. The web companion keeps credentials in memory. Codes copied to the clipboard may remain in clipboard history. Use **Stop sharing** to revoke the connection. This cannot recall information already transmitted.

| Selected service | API host |
| --- | --- |
| [Groq](https://groq.com/privacy-policy/) | `api.groq.com` |
| [Google Gemini](https://ai.google.dev/gemini-api/terms) | `generativelanguage.googleapis.com` |
| [OpenAI](https://openai.com/policies/privacy-policy/) | `api.openai.com` |
| [Anthropic](https://www.anthropic.com/legal/privacy) | `api.anthropic.com` |
| [OpenRouter](https://openrouter.ai/privacy) | `openrouter.ai` |
| [DeepSeek](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) | `api.deepseek.com` |

For direct Local and Cloud requests, AutoQuiz does not include the page address, screenshots, cookies or your other filled responses as separate model inputs. The form website can read answers as they are entered and may save drafts or receive data when you advance. Auto-next follows supported Google Forms sections using the same answer source until it stops. Clear Auto-next to review each section first. You control final submission.

## Storage and controls

AutoQuiz keeps the active fill in memory and retains the latest fill status for the tab until another run, tab closure or the end of the browser session. Closing the popup leaves the fill running. Reopen it and click **Cancel** to stop. The selected provider may still process a request it already received. AutoQuiz does not maintain a form history.

AutoQuiz stores the imported answer key’s filename and JSON contents, the selected answer source and the Auto-next preference in local extension storage. Click **Remove** in Answer key to delete the saved copy, or **Replace JSON file** to save a different file. Exporting a blank answer key downloads the form’s questions and choices with empty answer fields. Existing responses and credentials are excluded.

A one-time key is used in memory. **Save preset** and **Update** store the name, provider, model ID and unencrypted API key in local extension storage. AutoQuiz remembers the selected preset. Anyone with access to that profile may be able to read saved keys and answer files.

To remove a preset, select it under Cloud and click **Delete**. Deleting a preset does not revoke the key at the provider. You can revoke optional site and data permissions in Firefox under about:addons, AutoQuiz, Permissions and data. In Chromium, manage site access under Extensions → AutoQuiz → Details. Deleting a preset or revoking permissions cannot recall information already sent to a service or form.

For questions, contact the maintainer through [AutoQuiz issues](https://github.com/ncvq/autoquiz/issues). Issues are public. Never include keys, private links or form responses.
