---
title: AI models
description: Where your home's AI model runs, Local or Cloud, adding one, and what reaches it.
sidebar:
  order: 2
---

An AI model lets the [Assistant](/assistant/) take requests in your own
words. Your home has one model in use, chosen in **Settings → AI Models**.
Without one, the Assistant takes its fast commands only.

## Where it runs

**Add a source** offers three places:

| Place                      | What it needs                                    | Marked |
| -------------------------- | ------------------------------------------------ | ------ |
| On Sanctum                 | The Ollama app, which runs models on Sanctum     | Local  |
| On a computer in your home | A Mac or PC that runs Ollama                     | Local  |
| With an AI provider        | OpenRouter, Anthropic or OpenAI, with an API key | Cloud  |

**Local** means what you ask stays in your home. **Cloud** means it goes to
the provider online. Every source in Settings, the Assistant's page and the
chat say which it is.

- **On Sanctum**, the models are the Ollama app's. A model large for
  Sanctum's computer answers slowly, and needs its memory.
- **On a computer**, Ollama must listen on your network: set `OLLAMA_HOST`
  to `0.0.0.0` there and start Ollama again. Enter the computer's address,
  such as `192.168.1.40`, with its port if it isn't 11434.
- **With a provider**, enter your own API key. Sanctum checks it, stores it
  encrypted and never shows it again.

Adding a source runs a check: Sanctum asks the model one short question, to
see that it answers and can use your home's tools. The check uses up to
about 1,000 tokens.

## Choosing the one in use

With more than one source, choose **Use** beside the one your home should
ask. Sanctum never switches on its own: when the source in use stops
answering, Settings and the Assistant's page say since when, and fast
commands go on working.

A conversation in the chat can ask another of your sources, chosen under
its field. That changes only the conversation.

**Tokens Used** shows how many tokens each model has used over the last 30
days.

## What reaches a model

A request that a fast command answers never reaches a model. One that does
reach it carries:

- what you asked, and the conversation's earlier exchanges, up to the last
  six;
- your home's floors, rooms and devices, by name;
- what the model reads or changes through the Assistant's tools, only
  within **What AI Agents Can Use** (see
  [What AI agents can use](/ai-agents/what-they-can-use/)).

A Cloud model gets only the exchanges that were answered in the cloud.
Where a conversation goes from a Local model to a Cloud one, the chat says
"Earlier messages stay local". Switching something off in What AI Agents
Can Use, or choosing another model, ends the requests under way, so a model
never acts on what it may no longer use.
