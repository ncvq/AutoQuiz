# AutoQuiz

## Summary

Fill unanswered fields with a JSON file, a chat reply, Ollama, a cloud model or a connected assistant. Review your answers and submit the form yourself.

## Description

Test a form you built, reuse answers for recurring questionnaires or work through a practice form. Open AutoQuiz from the Firefox toolbar, choose an answer source and click Fill unanswered fields. You can close the popup while it works and reopen it to check progress or cancel.

• Answer key works without an account or model. Select a JSON file that pairs each question with its answer. For multiple selections, use an array of option labels.
• For web chat, copy a prompt from Answer key and paste it into your preferred chat. Paste the reply back into AutoQuiz and review it before applying.
• MCP connects a companion to an assistant. Share the current tab for per-section review or allow automatic filling of Google Forms links while connected. Choose Stop sharing to end access.
• Local uses Ollama on your computer. Install Ollama and a model such as qwen2.5:3b separately.
• Cloud supports Groq, Google Gemini, OpenAI, Anthropic (Claude), OpenRouter and DeepSeek. The service you choose receives your API key, question text, choices and field constraints. OpenRouter forwards requests to a model provider. Provider limits and charges may apply. Saved presets are stored unencrypted in your browser profile.

AutoQuiz supports standard text fields, numbers, radio buttons, checkboxes and select menus, plus some Google Forms and Microsoft Forms controls. On Google Forms, Auto-next is enabled by default and can follow Next or Susunod across sections. Turn it off to review each section separately. Websites may save answers as you go.

Use AutoQuiz only where automation is allowed. It can miss embedded forms, unlabeled grids, image-only questions and custom controls. AI answers can be wrong. Check each response before you submit.

## Listing settings

- Firefox Desktop, minimum version 140
- Suggested category — Other, or a productivity category if offered
- License — MIT
- Homepage — https://github.com/ncvq/autoquiz
- Support — https://github.com/ncvq/autoquiz/issues
- Suggested tags — forms, autofill, productivity, ollama
- Icon — src/extension/icon.png
- Privacy policy — paste the contents of docs/PRIVACY.md into the policy field

## Screenshot captions in upload order

1. Fill four question types with a local JSON answer key and review the results.
2. Select an installed Ollama model for local answers.
3. Choose a cloud model and save a preset or use a one-time API key.

## Release notes

AutoQuiz 1.9.0 includes a shared browser extension ZIP, a web chat workflow under Answer key and local and experimental web MCP connections.
