# AutoQuiz

## Summary

Fill unanswered form fields with a JSON answer key, a local Ollama model or a cloud provider. Review the results in your current tab and decide when to submit.

## Description

Test a form you built, reuse answers for recurring questionnaires or work through a practice form. Open AutoQuiz from the Firefox toolbar, choose an answer source and click Fill unanswered fields. You can close the popup while it works and reopen it to check progress or cancel.

• Answer key works without an account or model. Select a JSON file that pairs each question with its answer. For multiple selections, use an array of option labels.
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
- Icon — firefox/icon.png
- Privacy policy — paste the contents of PRIVACY.md into the policy field

## Screenshot captions in upload order

1. Fill four question types with a local JSON answer key and review the results.
2. Select an installed Ollama model for local answers.
3. Choose a cloud model and save a preset or use a one-time API key.

## Release notes

Added a Cancel button for active fills and a blank JSON export under Answer key. Google Forms exports include all sections and omit existing responses.
