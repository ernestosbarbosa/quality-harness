import json

from harness.llm import LlmResponse
from harness.operation import MeteredClient, Pricing, estimate_cost, operation_from, percentile, pricing_from_env, read_traces
from harness.report import render_operation


def trace(outcome="ok", attempts=1, cost=0.0001, latency=100, flags=None, tokens=(100, 10)):
    return {
        "outcome": outcome,
        "attempts": attempts,
        "estimatedCostUsd": cost,
        "latencyMs": latency,
        "flags": flags or [],
        "inputTokens": tokens[0],
        "outputTokens": tokens[1],
    }


class Fake:
    name = "fake"

    def complete(self, system, user, max_tokens=300):
        return LlmResponse(text="5", model="m", input_tokens=40, output_tokens=1)


def test_preco_com_as_mesmas_regras_da_app():
    assert pricing_from_env({"LLM_PRICE_INPUT_USD_PER_MTOK": "0.40", "LLM_PRICE_OUTPUT_USD_PER_MTOK": "1.60"}) == Pricing(0.4, 1.6)
    assert pricing_from_env({"LLM_PRICE_INPUT_USD_PER_MTOK": "0.40"}) is None
    assert pricing_from_env({"LLM_PRICE_INPUT_USD_PER_MTOK": "x", "LLM_PRICE_OUTPUT_USD_PER_MTOK": "1"}) is None
    assert pricing_from_env({"LLM_PRICE_INPUT_USD_PER_MTOK": "-1", "LLM_PRICE_OUTPUT_USD_PER_MTOK": "1"}) is None
    assert pricing_from_env({"LLM_PRICE_INPUT_USD_PER_MTOK": "inf", "LLM_PRICE_OUTPUT_USD_PER_MTOK": "1"}) is None
    assert estimate_cost(1_000_000, 1_000_000, Pricing(0.4, 1.6)) == 2.0
    assert estimate_cost(10, 10, None) is None


def test_medidor_repassa_e_conta():
    judge = MeteredClient(Fake())
    assert judge.complete("s", "u").text == "5"
    judge.complete("s", "u")
    assert (judge.name, judge.calls, judge.input_tokens, judge.output_tokens) == ("fake", 2, 80, 2)


def test_percentil_por_posto_mais_proximo():
    assert percentile([], 50) is None
    assert percentile([30, 10, 20], 50) == 20
    assert percentile(list(range(1, 21)), 95) == 19
    assert percentile([7], 95) == 7


def test_soma_a_operacao_dos_traces():
    traces = [trace(), trace(attempts=2, cost=0.0003, latency=300, flags=["possible-prompt-injection:x"]), trace("contract", attempts=2)]
    judge = MeteredClient(Fake())
    judge.complete("s", "u")
    operation = operation_from(traces, judge, Pricing(0.4, 1.6))
    assert operation["priced"] is True
    assert operation["triage"] == {
        "calls": 3,
        "outcomes": {"contract": 1, "ok": 2},
        "attempts": 5,
        "retried": 2,
        "retry_rate": 0.667,
        "input_tokens": 300,
        "output_tokens": 30,
        "cost_usd": 0.0005,
        "cost_per_call_usd": 0.000167,
        "latency_ms": {"p50": 100, "p95": 300, "max": 300},
        "flagged": 1,
    }
    assert operation["judge"] == {"calls": 1, "input_tokens": 40, "output_tokens": 1, "cost_usd": 0.000018}


def test_sem_preco_em_algum_trace_o_custo_nao_e_inventado():
    operation = operation_from([trace(), trace(cost=None)], None, None)
    assert operation["triage"]["cost_usd"] is None
    assert operation["triage"]["cost_per_call_usd"] is None
    assert operation["judge"] is None
    assert operation_from([], None, None)["triage"]["retry_rate"] == 0.0


def test_le_os_traces_em_jsonl(tmp_path):
    file = tmp_path / "traces.jsonl"
    assert read_traces(file) == []
    file.write_text(json.dumps(trace()) + "\n\n" + json.dumps(trace("invalid")) + "\n", encoding="utf-8")
    assert [t["outcome"] for t in read_traces(file)] == ["ok", "invalid"]


def test_operacao_no_markdown():
    judge = MeteredClient(Fake())
    priced = "\n".join(render_operation(operation_from([trace(), trace(attempts=2)], judge, Pricing(0.4, 1.6)), "live"))
    assert "| Chamadas | 2 | 0 |" in priced
    assert "| Novas tentativas | 1 (50%) | - |" in priced
    assert "US$ 0.0002 (US$ 0.00010 por chamada)" in priced
    assert "Sem preço configurado" not in priced and "modo gravado" not in priced
    unpriced = "\n".join(render_operation(operation_from([trace(cost=None)], None, None), "recorded"))
    assert "| Custo | sem preço | - |" in unpriced
    assert "Sem preço configurado" in unpriced and "No modo gravado" in unpriced
    empty = "\n".join(render_operation(operation_from([], None, None), "recorded"))
    assert "| Desfechos | - | - |" in empty and "| Latência p50 / p95 | - / - | - |" in empty
