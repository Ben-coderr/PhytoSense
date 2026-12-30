"""
Medical and agronomic disclaimers, in the three languages the app serves.

Every therapeutic surface carries one. The catalogue is built from academic
phytochemistry studies: it records what compounds and activities those studies
reported, not clinical guidance, and it holds no doses. Saying so next to a
ranked list of plants for a health need is the difference between a research
tool and apparent medical advice.
"""

from typing import Dict

LANGUAGES = ("fr", "en", "ar")


def _pick(texts: Dict[str, str], lang: str) -> str:
    return texts.get(lang) or texts["fr"]


THERAPEUTIC: Dict[str, str] = {
    "fr": (
        "Ces informations proviennent d'études académiques de phytochimie et ne "
        "constituent pas un avis médical. Elles ne remplacent ni un diagnostic ni "
        "un traitement prescrit. Le catalogue ne contient aucune posologie. "
        "Consultez un médecin ou un pharmacien avant tout usage thérapeutique, en "
        "particulier en cas de grossesse, d'allaitement, chez l'enfant, ou si vous "
        "suivez un traitement médicamenteux."
    ),
    "en": (
        "This information comes from academic phytochemistry studies and is not "
        "medical advice. It replaces neither a diagnosis nor prescribed treatment, "
        "and the catalogue contains no dosages. Consult a doctor or pharmacist "
        "before any therapeutic use, particularly during pregnancy or "
        "breastfeeding, in children, or alongside any medication."
    ),
    "ar": (
        "هذه المعلومات مستخرجة من دراسات أكاديمية في الكيمياء النباتية وليست "
        "نصيحة طبية. لا تغني عن التشخيص ولا عن العلاج الموصوف، ولا يحتوي الفهرس "
        "على أي جرعات. استشر طبيبًا أو صيدليًا قبل أي استعمال علاجي، خاصة أثناء "
        "الحمل أو الرضاعة، وعند الأطفال، أو مع أي دواء."
    ),
}

PREDICTION: Dict[str, str] = {
    "fr": (
        "Prédiction déduite des composés enregistrés pour cette plante. Il s'agit "
        "d'une hypothèse de travail, non d'un résultat expérimental, et elle n'a "
        "aucune valeur médicale."
    ),
    "en": (
        "Prediction inferred from the compounds recorded for this plant. It is a "
        "working hypothesis, not an experimental result, and carries no medical "
        "weight."
    ),
    "ar": (
        "توقّع مستنتج من المركّبات المسجّلة لهذه النبتة. هو فرضية عمل وليس نتيجة "
        "تجريبية، ولا قيمة طبية له."
    ),
}

AGRONOMIC: Dict[str, str] = {
    "fr": (
        "Diagnostic agronomique préventif basé sur les symptômes déclarés. "
        "Pour une culture professionnelle, confirmer par une analyse en laboratoire."
    ),
    "en": (
        "Preventive agronomic assessment based on the symptoms you reported. "
        "For professional growing, confirm with a laboratory analysis."
    ),
    "ar": (
        "تقييم زراعي وقائي مبني على الأعراض المصرّح بها. في الزراعة المهنية، "
        "يُستحسن تأكيده بتحليل مخبري."
    ),
}


def therapeutic(lang: str = "fr") -> str:
    return _pick(THERAPEUTIC, lang)


def prediction(lang: str = "fr") -> str:
    return _pick(PREDICTION, lang)


def agronomic(lang: str = "fr") -> str:
    return _pick(AGRONOMIC, lang)
