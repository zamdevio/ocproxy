# OpenCode Go — model & allowance field guide

> Adapted for this `ocproxy` setup (Cursor → local proxy → OpenCode Go).
> Original data verified **2026-12-02** against `https://opencode.ai/inference/go/v1/models`
> and the live usage endpoint; adapted **2026-12-04**. Prices/limits change — re-check the
> endpoints at the bottom before trusting a number.
>
> Scope: what each Go model costs you, how the monthly allowance is actually metered, and
> which model to pick when you need a large `max_tokens` budget.

---

## 30-second version

| Job | Model | Why |
|---|---|---|
| **Default / daily driver** | `beam-contributor` | ∞ free, 1M ctx, tools + reasoning — **trains on your data** |
| **Upgrade when stuck** | `glm-5.3` | $200 cap, 1M ctx, ZDR, tools + reasoning — works now |
| **Cheap high-volume / after Global** | `deepseek-v4.1-flash` | ~2.6B tokens/mo, 384k output, vision, ZDR |
| **Cheapest paid / private code** | `hy4-flash` | Cheapest per token, ~5.2B tokens/mo, vision, ZDR |
| **Subagents / small-fast** | `iceman-contributor-free` | ∞ free, 262k ctx — **trains on your data** |
| **Premium, when stuck** | `kimi-k3.1-pro` | 1M in/out, ZDR — only ~85M tokens/mo |

**The one rule that keeps the month alive:** stay under **~3% of the monthly allowance per day**
and **~20–25% per week**. The hard caps are 20% per 5 h and 50% per week, so front-loading one
day can lock you out of the rest of the week. On the ∞ models none of this applies — they do not
touch the meter at all.

**Privacy rule:** `beam-contributor` and `iceman-contributor-free` are free because they train on
your prompts. Use them for open-source/throwaway work. For proprietary code, switch to
`hy4-flash` (cheapest paid, ZDR), `glm-5.3` (strong paid, ZDR), or
`deepseek-v4.1-flash` (ZDR, needs Global).

---

## How the allowance actually works

OpenCode Go is **not** a token bucket. It is a set of **dollar caps, one per model**, and every
request is charged at the model's token prices against the cap for the model you used.

- Each model's monthly cap is shown below (`$15`, `$60`, `$200`, …).
- The caps are **not additive**: using 10% of GLM-5.3's $200 cap and 10% of Kimi K3's $15 cap
  means 20% of *your monthly allowance* is gone, even though the dollar figures differ.
  Read every cap as "100% of one model".
- **5-hour limit = 20%** of that model's monthly cap. The window starts on your first request
  and lasts 5 hours.
- **Weekly limit = 50%** of the cap. Resets **Monday 00:00 UTC**.
- **Monthly cap** resets on your billing anniversary.
- Hit a cap → requests 429 until the window resets, **or** use a free/∞ model, **or** turn on
  **Extra Usage** (falls back to Console credit at pay-as-you-go rates).

### What the meter really charges

The `/inference/go/openai/v1/chat/completions` response contains two cost fields:

```json
"opencode": {
  "list_cost": 0.00221056,
  "allowance": 0.00066317
}
```

**Trust the usage endpoint, not `allowance`.** `allowance` is advisory and can be off by a
model-specific factor (GLM reports 0.3×, Haiku 4×). The quota moves on **list price against the
model's Go cap**. Budget by `/inference/go/v1/usage` percentages.

### Prompt caching is the biggest lever

Measured on `glm-5.3` with an 8,016-token prompt:

| Call | Billed | Cost |
|---|---|---|
| First (cache write) | 8,016 input | `$0.01126` |
| Second (cache read) | 7,936 cached + 80 input | `$0.00221` |

**~5.1× cheaper on the second call.** Keep the prefix stable and caching does most of the work.

---

## Models (chat only, sorted by tokens per month)

Estimates assume a **cache-heavy coding-agent mix**: 85% cache reads, 12% fresh input, 3% output.
If your client does not cache (or keeps rewriting early context), **divide the token column by
roughly 3×**.

`Tokens/5h` = 20% of the monthly figure. `Req/5h` is OpenCode's own estimate (typical agent turns).
`$ in / out / cache` are per 1M tokens. **Max out** is the output-token ceiling — important when you
set `max_tokens` in Cursor.

| Model | id | Cap | Tokens/mo¹ | Tokens/5h¹ | Req/5h | Ctx | Max out | $ in / out / cache² | Flags |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| Hy4 flash | `hy4-flash` | $100 | 5.16B | 1.03B | 60700 | 1M | 66k | 0.07 / 0.281 / 0.003 | V, ZDR |
| Muse Spark 1.2 Contributor | `muse-spark-1.2-contributor` | $60 | 3.05B | 609M | 45300 | 1M | 131k | 0.1 / 0.2 / 0.002 | V, **TRAINS**, region |
| Muse Spark 1.3 Contributor | `muse-spark-1.3-contributor` | $60 | 3.05B | 609M | 45300 | 1M | 131k | 0.1 / 0.2 / 0.002 | V, **TRAINS**, region |
| DeepSeek V4.1 Flash 1017 | `deepseek-v4.1-flash` | $100 | 2.59B | 519M | 43300 | 1M | 384k | 0.15 / 0.6 / 0.003 | V, ZDR, **peak 2×**, Global |
| MiMo-V2.6-Flash | `mimo-v2.6-flash` | $60 | 2.18B | 435M | 30100 | 1M | 131k | 0.14 / 0.28 / 0.0028 | V, ZDR |
| GLM-5.3-Flash | `glm-5.3-flash` | $60 | 1.03B | 205M | 6320 | 1M | 131k | 0.15 / 0.5 / 0.03 | V, ZDR |
| Hy3 | `hy3` | $60 | 938M | 188M | 4300 | 256k | 128k | 0.14 / 0.58 / 0.035 | ZDR |
| LongCat-2.5 | `longcat-2.5` | $60 | 778M | 156M | 11400 | 1M | 262k | 0.3 / 1.2 / 0.006 | V, ZDR, Global |
| Qwen3.8 Flash | `qwen3.8-flash` | $30 | 656M | 131M | 5400 | 1M | 131k | 0.15 / 0.47 / 0.016 | V, ZDR |
| MiniMax-M3 | `minimax-m3` | $60 | 488M | 98M | 3210 | 1M | 131k | 0.3 / 1.2 / 0.06 | V, ZDR |
| Qwen3.7 Plus | `qwen3.7-plus` | $60 | 462M | 92M | 4310 | 1M | 66k | 0.4 / 1.6 / 0.04 | V, ZDR |
| GPT-6 Luna | `gpt-6-luna` | $15 | 423M | 85M | 4230 | 1M | 128k | 0.1 / 0.5 / 0.01 | V |
| Claude Haiku 5.5 | `claude-haiku-5-5` | $15 | 423M | 85M | 3850 | 1M | 128k | 0.1 / 0.5 / 0.01 | V |
| MiniMax M3.1 Flash | `minimax-m3.1-flash` | $20 | 410M | 82M | 3880 | 1M | 512k | 0.15 / 0.6 / 0.015 | V, ZDR |
| **GLM-5.3** | `glm-5.3` | **$200** | 384M | 77M | 2640 | 1M | 131k | 1.4 / 4.4 / 0.26 | ZDR |
| Hy4 | `hy4` | $60 | 285M | 57M | 2710 | 1M | 66k | 0.834 / 2.501 / 0.042 | V, ZDR |
| GPT-5.6 Luna | `gpt-5.6-luna` | $15 | 195M | 39M | 2050 | 1M | 128k | 0.2 / 1.2 / 0.02 | V |
| MiMo-V2.6-Pro | `mimo-v2.6-pro` | $15 | 184M | 37M | 3260 | 1M | 131k | 0.435 / 0.87 / 0.003625 | V, ZDR |
| Hy4 preview | `hy4-preview` | $30 | 142M | 28M | 1350 | 1M | 66k | 0.834 / 2.501 / 0.042 | ZDR |
| DeepSeek V4 Pro | `deepseek-v4-pro` | $15 | 95M | 19M | 1040 | 1M | 384k | 0.66 / 1.98 / 0.022 | ZDR, **peak 2×**, Global |
| Kimi K3.1 Pro | `kimi-k3.1-pro` | $60 | 85M | 17M | 588 | 1M | 1M | 2 / 10 / 0.2 | V, ZDR |
| Step 5 | `step-5` | $15 | 52M | 10M | 426 | 1M | 66k | 1 / 2.7 / 0.1 | V, ZDR |
| Qwen4 Max | `qwen4-max` | $15 | 40M | 8M | 463 | 1M | 262k | 1.5 / 4.5 / 0.075 | V, ZDR |
| Qwen3.8 Max | `qwen3.8-max` | $15 | 24M | 5M | 162 | 1M | 131k | 2 / 6 / 0.25 | V, ZDR |
| Grok 4.7 | `grok-4.7` | $15 | 18M | 4M | 169 | 500k | 500k | 2 / 6 / 0.5 | V |
| Kimi K3 | `kimi-k3` | $15 | 14M | 3M | 98 | 1M | 1M | 3 / 15 / 0.3 | V, ZDR |
| Gemini 4 Argon | `gemini-4-argon` | $15 | 12M | 2M | 142 | 1M | 66k | 4 / 20 / 0.2 | V |
| Iceman Contributor Free | `iceman-contributor-free` | ∞ | ∞ | ∞ | ∞ | 262k | 131k | 0 / 0 / 0 | **TRAINS** |
| Beam Contributor | `beam-contributor` | ∞ | ∞ | ∞ | ∞ | 1M | 131k | 0 / 0 / 0 | **TRAINS**, region |

¹ Cache-heavy estimate; without cache divide by ~3×.  
² `cache` is the cache **read** price. Cache writes cost more.  
³ Gemini 4 Argon carried a 50% launch discount through 2026-11-30; re-check before relying on it.
The `/inference/v1/models` catalog can show different prices from `/inference/go/v1/models` — the
**Go** catalog is the one the Go meter charges against.

**Flags**

- `V` = vision input (PNG/JPEG/GIF/WebP).
- `ZDR` = zero data retention.
- `TRAINS` = prompts/completions may be used to train models. Do **not** send private code.
- `region` = unavailable in some countries (Meta/Beam policy).
- `Global` = hosted outside EU/US; enable **Global** in Console → Settings → Privacy → Regions.
- `peak 2×` = DeepSeek charges **2× on weekdays 01:00–04:00 and 06:00–10:00 UTC**.

### Decision and embedding models

Billed at list price with **no Go discount**:

- Decision: `jev-1.14`, `gemini-decision-1`, `gpt-6-luna-decision` — no tools, not chat.
- Embeddings: `text-embedding-3-small`, `qwen3-embedding-8b`, `gemini-embedding-2`.
- Decision/embedding requests do **not** need `x-opencode-session` (the proxy still sends it).

---

## Picking a model / max_tokens guidance

**Tiers by cost per token (cheapest → most expensive):**

1. **Volume tier** — `hy4-flash`, `deepseek-v4.1-flash`, `mimo-v2.6-flash`,
   `glm-5.3-flash`, `hy3`, `longcat-2.5`, `qwen3.8-flash`. 0.6–5B tokens/mo.
   Use for refactors, tests, boilerplate, log reading, subagents.
2. **Workhorse tier** — `glm-5.3`, `claude-haiku-5-5`, `gpt-6-luna`, `minimax-m3`,
   `qwen3.7-plus`. 380–490M tokens/mo. Use for normal feature work.
3. **Premium tier** — `kimi-k3.1-pro`, `deepseek-v4-pro`, `qwen4-max`, `step-5`.
   40–95M tokens/mo. Use for hard debugging / architecture.
4. **Luxury tier** — `kimi-k3`, `grok-4.7`, `qwen3.8-max`, `gemini-4-argon`.
   12–24M tokens/mo. A handful of long sessions can eat a week's budget.

**Measured sanity check** (two small coding tasks, 2 runs each):

| Model | Passed | Note |
|---|---:|---|
| `beam-contributor` | 4/4 | clean code, no wasted reasoning |
| `iceman-contributor-free` | 4/4 | clean code, 262k context |
| `hy4-flash` | 2/4 | burned the whole output budget on reasoning; still failed at 20k tokens |
| `glm-5.3` | 2/4 at 8k | passed the parser task with a 20k output budget |

**Max out matters in Cursor:**

- `glm-5.3`, `hy4-flash` and similar reasoning models can spend the *entire* output budget on
  thinking. Give them a high `max_tokens` (20k+) or lower reasoning effort. At 8k output they may
  fail before answering.
- `kimi-k3.1-pro`, `kimi-k3` and `longcat-2.5` expose **1M / 262k max output** — the best choices
  when an agent turn needs to emit a very large patch. They burn the cap fast.
- `beam-contributor` and `iceman-contributor-free` have a 131k output ceiling and cost nothing,
  but they train on your data.

---

## Budget rules

- **Per day:** ≤ 3% of the monthly allowance (100% ÷ 30 days).
  On GLM-5.3 that is ~11.5M tokens/day; on Hy4-flash ~155M/day.
- **Per week:** ≤ 20–25% (hard weekly cap is 50%, so this leaves 2× headroom).
- **Per 5 h window:** ≤ 8–10% (hard cap is 20%). Two heavy windows a day is the ceiling.
- If you spike, stop and check `/inference/go/v1/usage` before the next session. The 5 h window
  starts on your first request, not on the clock hour.
- Turn on **Extra Usage** only if you have Console credit; otherwise a cap is a hard stop.

---

## The unlimited models (∞)

Two Go models have **no monthly cap** and **zero token price**:

| Model | id | Ctx | Max out | Retention | Catch |
|---|---|---|---:|---|---|
| Beam Contributor | `beam-contributor` | 1M | 131k | 30 days | Trains on data; unavailable in some countries |
| Iceman Contributor Free | `iceman-contributor-free` | 262k | 131k | Not ZDR | Trains on data; "limited time" |

They do **not** draw from your allowance and bill `$0`. They are free because your prompts and
completions are used to improve/train the models.

**To enable them** (without it you get `400 Every provider serving this model trains on request data`):

> Console → Settings → Privacy → **Allow paid endpoints that train on request data**

**Use them for:** open-source repos, throwaway scripts, log triage, test generation,
summarizing public docs.

**Never use them for:** proprietary code, customer data, credentials, anything under NDA.

The Muse Spark Contributor models are **not** unlimited — they have a $60 cap — but they are
cheap and also train on data. Same privacy rule applies.

> The regular OpenCode free models (`big-pickle`, `*-free`) are a different product: they are
> gated to the OpenCode client and return `403/429` from other clients. They are not a fallback here.

---

## Privacy / retention cheat sheet

| Retention | Models |
|---|---|
| **0 days (ZDR)** | GLM-5.3, GLM-5.3-Flash, Kimi K3, Kimi K3.1 Pro, Qwen3.8 Max/Flash, Qwen3.7 Plus, Qwen4 Max, MiniMax-M3, MiniMax M3.1 Flash, MiMo-V2.6-Pro/Flash, Hy3, Hy4, Hy4 preview, Hy4 flash, LongCat-2.5, Step 5, DeepSeek V4.1 Flash*, DeepSeek V4 Pro* |
| **30 days** | Grok 4.7, GPT-6 Luna, GPT-5.6 Luna, Claude Haiku 5.5, Beam Contributor |
| **55 days** | Gemini 4 Argon |
| **Not ZDR** | Muse Spark 1.2/1.3 Contributor, Iceman Contributor Free |

\* DeepSeek ZDR agreement renews monthly. Training is **off** for every model above except the
Contributor models (Muse Spark 1.2/1.3, Beam, Iceman).

---

## Notes specific to this proxy

- The proxy injects `x-opencode-session` from `config.json`. A stable session id is required by Go;
  without it you get `400 MissingSessionID`.
- The proxy also normalizes empty assistant/tool message content that Cursor's agent sends during
  tool loops. If you see `400 invalid_request_error` about `messages[n].content`, ensure you are
  running the current `proxy.mjs`.
- Use a **personal API key** (`oc_sk_...`) or a service-account key from a workspace with Go — not
  an OAuth token that will expire.
- If a model returns `400 hosted outside Europe and the United States`, enable **Global** in
  Console → Settings → Privacy → Regions. This is required for DeepSeek and LongCat.
- Free-tier models return `403` from other clients; use paid/Go model IDs in Cursor.
- Restarting `ocproxy` creates a new tunnel URL. Check it with `ocproxy status`.

---

## Gotchas / FAQ

| Symptom | Cause | Fix |
|---|---|---|
| `400 MissingSessionID` | No `x-opencode-session` header | Proxy injects it from config |
| `403 Forbidden` with a generic client | Blocked user agent | Proxy sets a real User-Agent |
| `400 hosted outside Europe and the United States` | Region setting | Enable **Global** (DeepSeek, LongCat) |
| `400 Every provider ... trains on request data` | Privacy toggle | Allow training endpoints (Muse, Beam, Iceman) |
| `429 FreeUsageLimitError` | You're calling a free model, not Go | Use a paid Go id; check the model string |
| `400 invalid_request_error` on `messages[n].content` | Empty content in tool loop | Update `proxy.mjs` (normalization) |
| Usage % looks lower than `allowance` suggests | `allowance` is advisory | Budget by `/inference/go/v1/usage` |
| 5 h cap hit mid-session | Window started earlier than you think | Wait for `rolling.resetsAt`, or switch to ∞ model |

**Refresh the data:**

```bash
curl https://opencode.ai/inference/go/v1/models
curl https://opencode.ai/inference/go/v1/usage \
  -H "Authorization: Bearer $OPENCODE_API_KEY"
```

Docs: <https://opencode.ai/docs/console/go/> · <https://opencode.ai/docs/console/api/models/> ·
<https://opencode.ai/docs/console/harnesses/>

---

*Numbers are estimates, not a bill. The only source of truth is `/inference/go/v1/usage`.*
