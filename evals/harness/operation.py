"""A operação de uma rodada do eval: chamadas, desfechos, novas tentativas,
tokens, custo e latência. A triagem vem dos traces da app (um por chamada de
POST /triage, fase 5); o juiz, de um medidor em volta do cliente dele. Entra no
relatório e no scorecard, não no gate: a liderança lê tendência, e o teto de
custo por chamada já é gate desde a fase 4 (o teto do prompt)."""

from __future__ import annotations

import json
import math
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from .llm import LlmClient, LlmResponse


@dataclass(frozen=True)
class Pricing:
    input_usd_per_million: float
    output_usd_per_million: float


def pricing_from_env(env: Mapping[str, str]) -> Pricing | None:
    """As mesmas variáveis e as mesmas regras de src/llm/cost.ts: sem as duas, ou com valor inválido, não há preço."""
    raw_in, raw_out = env.get("LLM_PRICE_INPUT_USD_PER_MTOK"), env.get("LLM_PRICE_OUTPUT_USD_PER_MTOK")
    if not raw_in or not raw_out:
        return None
    try:
        value_in, value_out = float(raw_in), float(raw_out)
    except ValueError:
        return None
    if not (math.isfinite(value_in) and math.isfinite(value_out)) or value_in < 0 or value_out < 0:
        return None
    return Pricing(value_in, value_out)


def estimate_cost(input_tokens: int, output_tokens: int, pricing: Pricing | None) -> float | None:
    if pricing is None:
        return None
    return round((input_tokens * pricing.input_usd_per_million + output_tokens * pricing.output_usd_per_million) / 1_000_000, 6)


class MeteredClient:
    """Repassa as chamadas e conta quantas foram e quantos tokens gastaram."""

    def __init__(self, inner: LlmClient) -> None:
        self.inner = inner
        self.name = inner.name
        self.calls = 0
        self.input_tokens = 0
        self.output_tokens = 0
        self.models: set[str] = set()

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        response = self.inner.complete(system, user, max_tokens)
        self.calls += 1
        self.models.add(response.model)
        self.input_tokens += response.input_tokens or 0
        self.output_tokens += response.output_tokens or 0
        return response


def read_traces(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def percentile(values: list[int], p: float) -> int | None:
    """Posto mais próximo: o menor valor com pelo menos p% dos valores até ele."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(p / 100 * len(ordered)) - 1)]


def operation_from(traces: list[dict], judge: MeteredClient | None, pricing: Pricing | None) -> dict:
    calls = len(traces)
    costs = [t.get("estimatedCostUsd") for t in traces]
    cost = round(sum(c for c in costs if c is not None), 6) if calls and all(c is not None for c in costs) else None
    retried = sum(1 for t in traces if t["attempts"] > 1)
    latencies = [int(t["latencyMs"]) for t in traces]
    triage = {
        "calls": calls,
        "outcomes": dict(sorted(Counter(t["outcome"] for t in traces).items())),
        "attempts": sum(t["attempts"] for t in traces),
        "retried": retried,
        "retry_rate": round(retried / calls, 3) if calls else 0.0,
        "input_tokens": sum(t["inputTokens"] for t in traces),
        "output_tokens": sum(t["outputTokens"] for t in traces),
        "cost_usd": cost,
        "cost_per_call_usd": round(cost / calls, 6) if cost is not None and calls else None,
        "latency_ms": {"p50": percentile(latencies, 50), "p95": percentile(latencies, 95), "max": max(latencies) if latencies else None},
        "flagged": sum(1 for t in traces if t.get("flags")),
    }
    judge_part = None
    if judge is not None:
        judge_part = {
            "calls": judge.calls,
            "input_tokens": judge.input_tokens,
            "output_tokens": judge.output_tokens,
            "cost_usd": estimate_cost(judge.input_tokens, judge.output_tokens, pricing),
        }
    return {"priced": pricing is not None, "triage": triage, "judge": judge_part}
