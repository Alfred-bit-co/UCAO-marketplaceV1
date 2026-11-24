import pytest

from app import create_app
from app import security
from app.routes import subscriptions


class FakeResponse:
    def __init__(self, status_code, payload=None):
        self.status_code = status_code
        self._payload = payload
        self.text = str(payload)

    def json(self):
        return self._payload


@pytest.fixture
def client(monkeypatch):
    app = create_app()
    app.config.update(
        TESTING=True,
        FEDAPAY_SECRET_KEY="sk_test",
        FEDAPAY_API_BASE_URL="https://sandbox-api.fedapay.com/v1",
        SUPABASE_URL="https://example.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY="service-key",
        SUPABASE_ANON_KEY="anon-key",
        SITE_URL="https://www.ucaomarketplace.com",
    )
    # Limites de débit remises à zéro entre deux tests.
    security._EVENTS.clear()
    monkeypatch.setattr(
        subscriptions,
        "_get_authenticated_user",
        lambda req: {"id": "11111111-1111-1111-1111-111111111111", "email": "vendeur@example.com", "token": "jwt"},
    )
    return app.test_client()


def test_standard_is_refused_without_calling_fedapay(client, monkeypatch):
    calls = []

    def no_network(*args, **kwargs):
        calls.append(args[0] if args else kwargs.get("url"))
        raise AssertionError("aucun appel réseau attendu pour STANDARD")

    monkeypatch.setattr(subscriptions.requests, "post", no_network)
    monkeypatch.setattr(subscriptions.requests, "get", no_network)
    monkeypatch.setattr(subscriptions.requests, "patch", no_network)

    response = client.post("/api/subscriptions/initiate", json={"tier": "standard"})

    assert response.status_code == 400
    assert response.get_json()["error"] == "Le palier STANDARD est gratuit : activez-le depuis la page Devenir vendeur."
    assert calls == []


def test_standard_is_no_longer_a_paid_tier():
    assert "STANDARD" not in subscriptions.TIER_PRICES
    assert subscriptions.TIER_PRICES == {"PREMIUM": 1500, "VIP": 5000}


def test_premium_payment_is_unchanged(client, monkeypatch):
    monkeypatch.setattr(
        subscriptions,
        "_load_payer_profile",
        lambda user_id: {"role": "VENDEUR", "is_active": True, "phone": "+22890000000"},
    )
    posted = []

    def fake_post(url, **kwargs):
        posted.append((url, kwargs.get("json")))
        if url.endswith("/rest/v1/subscription_payments"):
            return FakeResponse(201, [{"id": "22222222-2222-2222-2222-222222222222"}])
        if url.endswith("/transactions"):
            return FakeResponse(200, {"v1/transaction": {"id": 4242}})
        if url.endswith("/transactions/4242/token"):
            return FakeResponse(200, {"url": "https://process.fedapay.com/abc"})
        raise AssertionError(f"appel inattendu : {url}")

    monkeypatch.setattr(subscriptions.requests, "post", fake_post)
    monkeypatch.setattr(subscriptions.requests, "patch", lambda url, **kwargs: FakeResponse(204))

    response = client.post("/api/subscriptions/initiate", json={"tier": "PREMIUM"})

    assert response.status_code == 201
    assert response.get_json() == {"payment_url": "https://process.fedapay.com/abc"}
    payment_insert = posted[0][1]
    assert payment_insert["tier"] == "PREMIUM" and payment_insert["amount"] == 1500
    fedapay_transaction = posted[1][1]
    assert fedapay_transaction["amount"] == 1500
    assert fedapay_transaction["callback_url"] == "https://www.ucaomarketplace.com/paiement/retour"
