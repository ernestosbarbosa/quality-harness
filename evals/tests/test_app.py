from harness.app import TriageApp, free_port


def test_free_port_e_valido():
    port = free_port()
    assert 1024 < port < 65536


def test_app_sobe_responde_e_falha_alto_sem_gravacao(tmp_path):
    """Sobe a API de verdade em modo gravado, com uma pasta de gravações vazia:
    /health responde, e /triage devolve 500 dizendo que falta gravar."""
    with TriageApp({"LLM_MODE": "recorded", "LLM_FIXTURES_DIR": str(tmp_path)}) as app:
        call = app.triage({"title": "Checkout não carrega para ninguém", "description": "Tela branca em todos os navegadores desde as 9h."})
    assert call.status == 500
    assert "Sem gravação" in call.body.get("detail", "")
    assert call.latency_ms >= 0


def test_app_valida_entrada_antes_do_modelo(tmp_path):
    with TriageApp({"LLM_MODE": "recorded", "LLM_FIXTURES_DIR": str(tmp_path)}) as app:
        call = app.triage({"title": "oi", "description": "x"})
    assert call.status == 400
    assert call.body["error"] == "Relato inválido"
