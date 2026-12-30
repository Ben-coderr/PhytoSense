# Getting the two free API keys

The app runs without any keys. Search, the therapeutic recommender, agronomy,
diagnosis and every offline feature work from local data. Two features need a
key, and without one they say so rather than inventing an answer:

| Feature | Needs | Without a key |
|---|---|---|
| Photo identification | Pl@ntNet (or Kindwise) | Reports that it needs a key; offers to save the photo for later |
| Deep AI research | Gemini (or Groq / OpenRouter / Mistral) | Returns 503 `requires_api_key`; there is no offline substitute |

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

## 3. Put them in `.env`

Create `.env` in the repository root (it is git-ignored) and add:

```
PLANTNET_API_KEY=<the key from my.plantnet.org>
GEMINI_API_KEY=<the key from aistudio.google.com>
```

You do not need `GEMINI_MODEL`. Set it only if the check below tells you the
default model is not available to your key.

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

## Placeholder keys are ignored on purpose

Values such as `your_plantnet_api_key_here` are treated as unset. Before, they
were sent as real credentials, so Pl@ntNet answered `401 Bad token` and an
unconfigured deployment looked like a service rejecting your photo.
