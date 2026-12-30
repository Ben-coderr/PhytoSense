# Getting the two free API keys

The app runs without any keys. Search, the therapeutic recommender, agronomy,
diagnosis and every offline feature work from local data. Two features need a
key, and without one they say so rather than inventing an answer:

| Feature | Needs | Without a key |
|---|---|---|
| Photo identification | Pl@ntNet (or Kindwise) | Reports that it needs a key; offers to save the photo for later |
| Deep AI research | Gemini and/or Groq (or OpenRouter / Mistral) | Returns 503; there is no offline substitute |

AI *prediction* is different: it works without a key, from the compounds
recorded for the plant, and returns `sufficient_data: false` when there are
none.

## 1. Pl@ntNet — photo identification

500 identifications a day on the free tier.

1. Create an account at **https://my.plantnet.org/**
2. Open **https://my.plantnet.org/account/settings** (My account → Settings)
3. Copy the **API key** shown there

## 2. Google Gemini — deep research

Free tier, no card required.

1. Go to **https://aistudio.google.com/apikey**
2. Sign in with a Google account and click **Create API key**
3. Copy the key

## 2b. Groq — a second AI provider (optional but recommended)

Free tier. Worth adding because Gemini's free tier often answers
`503 UNAVAILABLE — this model is currently experiencing high demand`, and the
provider router then fails over to Groq automatically.

1. Sign in at **https://console.groq.com/**
2. Open **https://console.groq.com/keys** and create a key

## 3. Put them in `.env`

Create `.env` in the repository root (it is git-ignored) and add:

```
PLANTNET_API_KEY=<the key from my.plantnet.org>
GEMINI_API_KEY=<the key from aistudio.google.com>
GROQ_API_KEY=<the key from console.groq.com>
```

### About `GEMINI_MODEL`

The default is `gemini-3.5-flash-lite`, chosen by testing against a live key
rather than from the docs. Two things to know:

- `gemini-3.8-flash` exists and is stable, but it is a heavy reasoning model
  and returned `504 DEADLINE_EXCEEDED` on this workload. The lite model answers
  the same question in about four seconds. Compound extraction is not
  reasoning-heavy, so the lite model is the better fit as well as the faster
  one.
- `gemini-2.5-flash` is deprecated and silently routes elsewhere.

Set `GEMINI_MODEL` only if the check below says the default is unavailable to
your key.

## 4. Check they work

```bash
python3 scripts/check_api_keys.py
```

This makes one real request per service. For Gemini it also lists the model IDs
your key can use — worth reading, because Google's model IDs change often and
the public docs disagree between locales. A wrong ID fails every call while
looking exactly like the model answering, since the provider router then falls
through to the deterministic rulebase. If the check says the default model is
unavailable, set `GEMINI_MODEL` in `.env` to one of the IDs it lists.

Then restart the API. `GET /v1/capabilities` will show the features as
available, and the dashboard's "clé requise" badge disappears.

## If research says it is unavailable although your key works

Free tiers refuse requests under load. The error distinguishes the two cases:

- **"needs an AI provider (GEMINI_API_KEY, …)"** — nothing is configured.
- **"configured but none could answer right now"** — a key is present and the
  provider refused. Transient; try again in half a minute.

A transient refusal opens the provider's circuit breaker for 20 seconds, so the
next request or two may fail fast before it recovers. Configuring both Gemini
and Groq largely avoids this, since the router fails over between them.

Groq answers `HTTP 403 Access denied. Please check your network settings.` for
networks it restricts, with or without a key — so a 403 says nothing about
whether your key is valid.

## Placeholder keys are ignored on purpose

Values such as `your_plantnet_api_key_here` are treated as unset. Before, they
were sent as real credentials, so Pl@ntNet answered `401 Bad token` and an
unconfigured deployment looked like a service rejecting your photo.
