"""Optional point-in-time bomb evidence from a SHA-matched local demo."""
from math import isfinite

import pandas as pd
from demoparser2 import DemoParser

from backend.core.common import hash_file

KIT = "CCSPlayerPawn.CCSPlayer_ItemServices.m_bHasDefuser"
DEFUSING = "CCSPlayerPawn.m_bIsDefusing"


def ct_flag(frame, prop):
    if frame is None or prop not in frame:
        return None
    ct = frame[frame.team_num.eq(3)]
    alive = ct[ct.is_alive.eq(True)]
    if alive[prop].eq(True).any():
        return True
    if len(ct) != 5 or ct.steamid.nunique() != 5 or ct.is_alive.isna().any() or alive[prop].isna().any():
        return None
    return False


def timer_at_plant(cvars, plant_tick):
    if cvars.empty or not {"name","tick","value"}.issubset(cvars):
        return None
    values = cvars[cvars.name.eq("mp_c4timer") & cvars.tick.le(plant_tick)]
    if values.empty or values.tick.max() == plant_tick:
        return None
    latest = pd.to_numeric(values.loc[values.tick.eq(values.tick.max()),"value"],errors="coerce").unique()
    if len(latest) == 1 and isfinite(latest[0]) and latest[0] > 0:
        return float(latest[0])
    return None


def tick_time(frame):
    if frame is None or "game_time" not in frame:
        return None
    times = frame.game_time.unique()
    return float(times[0]) if len(times) == 1 and pd.notna(times[0]) and isfinite(times[0]) else None


def bomb_window(frames, cvars, plant_tick, tick):
    if plant_tick is None or tick <= plant_tick:
        return {}
    before = frames.get(tick-1)
    timer = timer_at_plant(cvars, plant_tick)
    times = [tick_time(frames.get(t)) for t in (plant_tick-1,plant_tick,tick-1,tick)]
    bounds = None
    if timer is not None and None not in times and times == sorted(times):
        bounds = [max(0, timer-(times[3]-times[0])), max(0,timer-(times[2]-times[1]))]
    return dict(plant_tick=int(plant_tick), sampled_tick=int(tick-1),
                timer_seconds=timer, seconds_bounds=bounds, kit=ct_flag(before,KIT),
                defusing=ct_flag(before,DEFUSING))


class BombEvidence:
    def __init__(self, demo, expected_hash):
        if hash_file(demo) != expected_hash:
            raise ValueError("Bomb evidence demo SHA-256 differs from facts")
        self.parser = DemoParser(str(demo))
        events = self.parser.list_game_events()
        self.cvars = self.parser.parse_event("server_cvar") if "server_cvar" in events else pd.DataFrame()

    def read(self, plant_tick, death_ticks):
        if plant_tick is None:
            return {}
        ticks = [int(t) for t in death_ticks if t > plant_tick]
        if not ticks:
            return {}
        requests = {plant_tick-1,plant_tick,*ticks,*(t-1 for t in ticks)}
        frame = self.parser.parse_ticks(["team_num","is_alive",KIT,DEFUSING,"game_time"],ticks=sorted(requests))
        groups = dict(tuple(frame.groupby("tick")))
        return {t:bomb_window(groups,self.cvars,plant_tick,t) for t in ticks}
