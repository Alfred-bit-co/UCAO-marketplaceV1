import pytest
import requests

from app import create_app
from app.routes import subscriptions
from app.routes.subscriptions import payment_refusal

STUDENT_WITH_CARD = {
    "role": "ACHETEUR",
    "is_active": True,
    "phone": "+22890000000",
    "student_id_url": "uuid/carte.jpg",
    "account_type": "etudiant",
    "verification_status": "pending",
}


def test_student_who_sent_card_can_pay():
    assert payment_refusal(STUDENT_WITH_CARD) is None


def test_student_without_card_is_refused():
    profile = {**STUDENT_WITH_CARD, "student_id_url": None}
    assert "carte d'étudiant" in payment_refusal(profile)


def test_named_admin_without_card_can_pay():
    profile = {**STUDENT_WITH_CARD, "student_id_url": None}
    assert payment_refusal(profile, is_named_admin=True) is None


def test_staff_must_be_approved():
    staff = {**STUDENT_WITH_CARD, "student_id_url": None, "account_type": "personnel"}
    assert "profession" in payment_refusal({**staff, "verification_status": "pending"})
    assert payment_refusal({**staff, "verification_status": "approved"}) is None


def test_suspended_account_is_refused_even_for_renewal():
    profile = {**STUDENT_WITH_CARD, "role": "VENDEUR", "is_active": False}
    assert "suspendu" in payment_refusal(profile)


def test_phone_is_required():
    assert "WhatsApp" in payment_refusal({**STUDENT_WITH_CARD, "phone": "  "})


def test_vendor_renewal_is_allowed():
    profile = {**STUDENT_WITH_CARD, "role": "VENDEUR", "student_id_url": None}
    assert payment_refusal(profile) is None


def test_missing_profile_is_refused():
    assert "Profil introuvable" in payment_refusal({})
    assert "Profil introuvable" in payment_refusal(None)


# ----- Carte facultative : interrupteur student_card_required (lu en base, fail-closed) -----

STUDENT_WITHOUT_CARD = {**STUDENT_WITH_CARD, "student_id_url": None}


class FakeResponse:
    def __init__(self, status_code, payload=None, invalid_json=False):
        self.status_code = status_code
        self._payload = payload
        self._invalid_json = invalid_json

    def json(self):
        if self._invalid_json:
            raise ValueError("pas du JSON")
        return self._payload


@pytest.fixture
def app_context():
    app = create_app()
    with app.app_context():
        yield


def test_switch_false_and_no_card_allows_payment():
    assert payment_refusal(STUDENT_WITHOUT_CARD, card_required=False) is None


def test_switch_true_and_no_card_is_refused():
    assert "carte d'étudiant" in payment_refusal(STUDENT_WITHOUT_CARD, card_required=True)


def test_only_exact_false_disables_the_card():
    for value in (None, "false", 0, "non"):
        assert "carte d'étudiant" in payment_refusal(STUDENT_WITHOUT_CARD, card_required=value)


def test_staff_rule_is_unchanged_when_card_is_optional():
    staff = {**STUDENT_WITHOUT_CARD, "account_type": "personnel", "verification_status": "pending"}
    assert "profession" in payment_refusal(staff, card_required=False)


def test_switch_reads_false_from_database(app_context, monkeypatch):
    monkeypatch.setattr(subscriptions, "_call_rpc", lambda name, params: FakeResponse(200, False))
    assert subscriptions._student_card_required() is False


@pytest.mark.parametrize(
    "fake",
    [
        FakeResponse(500, {"message": "erreur"}),
        FakeResponse(404, None),
        FakeResponse(200, invalid_json=True),
        FakeResponse(200, "false"),
        FakeResponse(200, None),
    ],
)
def test_rpc_error_or_odd_value_means_card_required(app_context, monkeypatch, fake):
    monkeypatch.setattr(subscriptions, "_call_rpc", lambda name, params: fake)
    required = subscriptions._student_card_required()
    assert required is True
    assert "carte d'étudiant" in payment_refusal(STUDENT_WITHOUT_CARD, card_required=required)


def test_network_error_means_card_required(app_context, monkeypatch):
    def boom(name, params):
        raise requests.ConnectionError("réseau coupé")

    monkeypatch.setattr(subscriptions, "_call_rpc", boom)
    required = subscriptions._student_card_required()
    assert required is True
    assert "carte d'étudiant" in payment_refusal(STUDENT_WITHOUT_CARD, card_required=required)
