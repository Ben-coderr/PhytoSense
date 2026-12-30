import logging
from typing import List, Optional, Dict, Any

from ..domain import disclaimers

logger = logging.getLogger("phytosense.diagnose")

# Controlled diagnostic database for plant diseases, deficiencies, and pests
DIAGNOSTIC_RULES = [
    {
        "id": "powdery_mildew",
        "name_fr": "Oïdium (Maladie du blanc)",
        "name_en": "Powdery Mildew",
        "name_ar": "مرض البياض الدقيقي",
        "category": "fungal",
        "triggers": ["white_spots", "powdery_coating", "leaf_curl"],
        "description": "Feutrage blanc farineux sur les faces supérieures des feuilles, déformation foliaire.",
        "organic_treatment": [
            "Pulvériser du bicarbonate de soude (5 g/L d'eau) mélangé à 1 cuillère à café de savon noir.",
            "Appliquer du purin de prêle riche en silice pour renforcer la cuticule des feuilles.",
            "Décoction d'ail ou solution aqueuse à 0.1% d'huile essentielle de Thym à thymol."
        ],
        "prevention": "Éviter de mouiller le feuillage lors des arrosages et aérer la plantation.",
        "description_en": "Powdery white felting on upper leaf surfaces, with leaf distortion.",
        "description_ar": "طبقة بيضاء دقيقية على السطح العلوي للأوراق مع تشوّه الورقة.",
        "organic_treatment_en": ["Spray baking soda (5 g per litre of water) mixed with a teaspoon of black soap.", "Apply horsetail manure, rich in silica, to strengthen the leaf cuticle.", "Garlic decoction, or a 0.1% aqueous solution of thymol-rich thyme essential oil."],
        "organic_treatment_ar": ["رشّ بيكربونات الصوديوم (5 غ/لتر ماء) مع ملعقة صغيرة من الصابون الأسود.", "استعمال منقوع ذنب الخيل الغني بالسيليس لتقوية بشرة الأوراق.", "مغلي الثوم أو محلول مائي بنسبة 0.1% من زيت الزعتر الأساسي الغني بالثيمول."],
        "prevention_en": "Avoid wetting the foliage when watering, and keep the planting well ventilated.",
        "prevention_ar": "تجنّب بلّ الأوراق عند السقي واحرص على تهوية جيدة بين النباتات."
    },
    {
        "id": "downy_mildew",
        "name_fr": "Mildiou",
        "name_en": "Downy Mildew",
        "name_ar": "مرض البياض الزغبي (الميلديو)",
        "category": "fungal",
        "triggers": ["yellow_patches", "brown_spots", "white_underside"],
        "description": "Taches d'huile jaunâtres sur la face supérieure, duvet grisâtre/violacé au revers.",
        "organic_treatment": [
            "Bouillie bordelaise (sulfate de cuivre) à dose raisonnée avant la propagation.",
            "Décoction de prêle en pulvérisation foliaire tous les 10 jours.",
            "Éliminer et brûler immédiatement les feuilles lourdement infectées."
        ],
        "prevention": "Favoriser une excellente circulation d'air et espacer les plants.",
        "description_en": "Yellowish oily patches on the upper surface, with greyish-purple down underneath.",
        "description_ar": "بقع صفراء زيتية على السطح العلوي وزغب رمادي بنفسجي على السطح السفلي.",
        "organic_treatment_en": ["Bordeaux mixture (copper sulphate) at a measured dose, before the disease spreads.", "Horsetail decoction sprayed on the leaves every 10 days.", "Remove and burn heavily infected leaves immediately."],
        "organic_treatment_ar": ["محلول بوردو (كبريتات النحاس) بجرعة معقولة قبل انتشار المرض.", "رشّ مغلي ذنب الخيل على الأوراق كل 10 أيام.", "إزالة الأوراق المصابة بشدة وحرقها فورًا."],
        "prevention_en": "Encourage good air circulation and space the plants generously.",
        "prevention_ar": "وفّر دوران هواء جيدًا وباعد بين النباتات."
    },
    {
        "id": "aphids",
        "name_fr": "Pucerons",
        "name_en": "Aphids",
        "name_ar": "حشرات المن",
        "category": "pest",
        "triggers": ["sticky_leaves", "curled_shoots", "tiny_insects"],
        "description": "Enroulement des jeunes pousses, présence de miellat collant et petites colonies d'insectes.",
        "organic_treatment": [
            "Savon noir liquide (20 ml/L d'eau tiède) pulvérisé directement sur les colonies le matin.",
            "Purin d'ortie dilué à 10% en répulsif foliaire.",
            "Introduire des prédateurs naturels (larves de coccinelles ou chrysopes)."
        ],
        "prevention": "Planter des aromatiques répulsives à proximité (Lavande, Romarin, Rue).",
        "description_en": "Young shoots curling, sticky honeydew, and small colonies of insects.",
        "description_ar": "التفاف البراعم الفتية ووجود ندوة عسلية لزجة ومستعمرات صغيرة من الحشرات.",
        "organic_treatment_en": ["Liquid black soap (20 ml per litre of lukewarm water) sprayed directly on the colonies in the morning.", "Nettle manure diluted to 10% as a leaf repellent.", "Introduce natural predators (ladybird larvae or lacewings)."],
        "organic_treatment_ar": ["الصابون الأسود السائل (20 مل/لتر ماء فاتر) يُرشّ مباشرة على المستعمرات صباحًا.", "منقوع القرّاص مخفّفًا إلى 10% كطارد ورقي.", "إدخال المفترسات الطبيعية (يرقات الدعسوقة أو أسد المنّ)."],
        "prevention_en": "Plant repellent aromatics nearby (lavender, rosemary, rue).",
        "prevention_ar": "ازرع نباتات عطرية طاردة بالجوار (الخزامى، إكليل الجبل، الفيجل)."
    },
    {
        "id": "nitrogen_deficiency",
        "name_fr": "Carence en azote (Chlorose générale)",
        "name_en": "Nitrogen Deficiency",
        "name_ar": "نقص النيتروجين (ازرقاق واصفرار الأوراق)",
        "category": "deficiency",
        "triggers": ["pale_leaves", "yellow_lower_leaves", "stunted_growth"],
        "description": "Jaunissement uniforme débutant par les feuilles les plus âgées à la base, tige grêle.",
        "organic_treatment": [
            "Apport de purin d'ortie pur ou peu dilué (très riche en azote assimilable).",
            "Griffage superficiel de corne broyée ou de tourteau végétal au pied.",
            "Paillage de compost mûr ou fumier décomposé."
        ],
        "prevention": "Maintenir un bon taux d'humus et associer des légumineuses (Fabacées) fixatrices d'azote.",
        "description_en": "Uniform yellowing starting with the oldest leaves at the base, and spindly stems.",
        "description_ar": "اصفرار منتظم يبدأ بالأوراق الأقدم في الأسفل مع سيقان ضعيفة.",
        "organic_treatment_en": ["Apply nettle manure, undiluted or barely diluted (very rich in available nitrogen).", "Lightly rake in ground horn or plant-based oilseed cake at the base.", "Mulch with mature compost or well-rotted manure."],
        "organic_treatment_ar": ["إضافة منقوع القرّاص صافيًا أو قليل التخفيف (غني جدًا بالآزوت الجاهز).", "خدش سطحي لمسحوق القرون أو كسبة نباتية عند قاعدة النبتة.", "تغطية التربة بسماد ناضج أو روث متحلل."],
        "prevention_en": "Keep humus levels up and interplant nitrogen-fixing legumes (Fabaceae).",
        "prevention_ar": "حافظ على نسبة دبال جيدة وأشرك البقوليات المثبّتة للآزوت."
    },
    {
        "id": "root_rot",
        "name_fr": "Pourriture des racines / Asphyxie",
        "name_en": "Root Rot / Overwatering",
        "name_ar": "تعفن الجذور والاختناق المائي",
        "category": "physiological",
        "triggers": ["wilting_wet_soil", "blackened_stem", "leaf_drop"],
        "description": "Flétrissement de la plante malgré un sol constamment humide, noircissement du collet.",
        "organic_treatment": [
            "Cesser immédiatement les arrosages et aérer la terre autour de la motte.",
            "Supprimer les racines ramollies ou brunes et rempoter dans un substrat drainant.",
            "Arroser avec une infusion de camomille ou de thym pour assainir le sol."
        ],
        "prevention": "Assurer un drainage sans faille (graviers au fond, sable de rivière mélangé à la terre).",
        "description_en": "The plant wilts although the soil stays constantly wet, and the collar blackens.",
        "description_ar": "ذبول النبتة رغم بقاء التربة رطبة باستمرار مع اسوداد منطقة التاج.",
        "organic_treatment_en": ["Stop watering immediately and aerate the soil around the root ball.", "Cut away softened or browned roots and repot into a free-draining substrate.", "Water with a chamomile or thyme infusion to clean up the soil."],
        "organic_treatment_ar": ["أوقف السقي فورًا وهوّ التربة حول الكتلة الجذرية.", "أزل الجذور الطرية أو البنية وأعد الغرس في تربة جيدة الصرف.", "اسقِ بمنقوع البابونج أو الزعتر لتطهير التربة."],
        "prevention_en": "Ensure flawless drainage (gravel at the bottom, river sand mixed into the soil).",
        "prevention_ar": "اضمن صرفًا لا تشوبه شائبة (حصى في القاع ورمل نهري ممزوج بالتربة)."
    }
]

def _localised(rule: Dict[str, Any], field: str, lang: str) -> Any:
    """The field in `lang`, falling back to French, which is always present."""
    if lang == "fr":
        return rule[field]
    return rule.get(f"{field}_{lang}") or rule[field]


def diagnose_symptoms(
    symptoms: List[str],
    plant_name: Optional[str] = None,
    lang: str = "fr",
) -> Dict[str, Any]:
    """
    Evaluates observed symptoms against the agronomic diagnostic rulebase.
    """
    matches = []
    normalized_symptoms = [s.lower().strip() for s in symptoms]

    for rule in DIAGNOSTIC_RULES:
        trigger_matches = [t for t in rule["triggers"] if t in normalized_symptoms]
        if trigger_matches:
            match_confidence = len(trigger_matches) / len(rule["triggers"])
            matches.append({
                "disease_id": rule["id"],
                "name_fr": rule["name_fr"],
                "name_en": rule["name_en"],
                "name_ar": rule["name_ar"],
                "category": rule["category"],
                "confidence_score": round(match_confidence, 2),
                "matched_symptoms": trigger_matches,
                # Localised, instead of always returning the French text --
                # the English and Arabic UIs used to show French prose here.
                "description": _localised(rule, "description", lang),
                "organic_treatment": _localised(rule, "organic_treatment", lang),
                "prevention": _localised(rule, "prevention", lang),
                "name": rule.get(f"name_{lang}") or rule["name_fr"],
            })

    # Sort by confidence score
    matches.sort(key=lambda x: x["confidence_score"], reverse=True)

    return {
        "plant_name": plant_name,
        "diagnoses_count": len(matches),
        "results": matches,
        "disclaimer": disclaimers.agronomic(lang)
    }
