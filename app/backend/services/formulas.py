"""Versioned public formula and source metadata for the About panel."""
FORMULAS = {
    'rating': {
        'id': 'dave-rating-2.0-estimate',
        'title_zh': 'Rating 2.0 估算', 'title_en': 'Rating 2.0 estimate',
        'official': False, 'version': '1.0.0',
        'formula': 'impact = 2.13*KPR + 0.42*(assists/rounds) - 0.41; rating = 0.0073*(KAST*100) + 0.3591*KPR - 0.5329*DPR + 0.2372*impact + 0.0032*ADR + 0.1587',
        'inputs': ['kills', 'deaths', 'assists', 'participated_rounds', 'kast_local', 'adr_raw'],
        'sources': [
            'https://dave.xn--tckwe/posts/reverse-engineering-hltv-rating/',
            'https://www.hltv.org/news/42485/introducing-rating-30',
            'https://www.hltv.org/news/43047/rating-30-adjustments-go-live',
            'https://www.hltv.org/news/45596/rating-30-receives-small-accuracy-improvements',
        ],
        'why_not_rating_30': 'HLTV 公布 Rating 3.0 的构成（六项子评分、经济调整、Round Swing、地图/经济胜率库），但没有公开完整可复现公式和所需基线数据；本应用没有这些输入，不能伪造官方评分。',
        'why_not_rating_30_en': 'HLTV publishes the components of Rating 3.0 (six sub-ratings, economy adjustment, Round Swing, map/economy win-probability tables) but not a complete reproducible formula or the required baselines. This app does not have those inputs and will not fabricate an official score.',
        'limitations': ['非 HLTV 官方评分', 'KAST 是本应用规则', 'ADR 为 adr_raw，可能含过量伤害', '缺失或零回合不计算'],
    },
    'swing': {
        'id': 'preplant-fair-duel-v1', 'title_zh': 'Round Swing 实验估算', 'title_en': 'Experimental Round Swing',
        'experimental': True, 'version': '1.0.0',
        'formula': 'mean signed elimination-probability change before the first plant, assuming each next duel is 50/50; percentage points per computable round',
        'sources': ['本应用 basic_stats/experimental.py；不引用 HLTV Round Swing 作为同口径'],
        'limitations': ['仅下包前', '每次对枪按 50/50', '不含地图、经济、装备、伤害、助攻', '不是 HLTV Round Swing'],
    },
    'awards': {
        'id': 'app-rating-swing-mvp-v1', 'title_zh': 'MVP / 背锅位（本应用规则）', 'title_en': 'MVP / liability (application rule)',
        'official': False, 'version': '1.0.0',
        'weights': {'rating': 0.65, 'swing': 0.35},
        'normalization': '对同时具备 Rating 与 Swing 的玩家分别做 min–max；常量范围记为 0.5。',
        'normalization_en': 'Min–max each of Rating and Swing across players with both inputs; a constant range is 0.5.',
        'tie_rule': '同分全部并列返回；不按姓名或队伍暗改。',
        'missing_rule': '缺任一输入者不参与排名，列入 excluded。',
        'source': '本应用透明规则；不是 HLTV 官方 MVP。',
    },
}
