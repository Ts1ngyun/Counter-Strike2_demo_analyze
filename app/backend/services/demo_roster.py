"""Read participating SteamIDs without running the analysis pipeline."""
import json
import sys
from demoparser2 import DemoParser


def players(path):
    parser = DemoParser(str(path))
    info = parser.parse_player_info()
    roster = {}

    def include(rows):
        for pid, name, team in rows.itertuples(index=False, name=None):
            if team in (2, 3) and str(pid).isdigit() and int(pid) > 0:
                roster[str(pid)] = str(name or roster.get(str(pid), ''))

    # Spawns can identify players who left before the final scoreboard.
    if 'player_spawn' in parser.list_game_events():
        spawns = parser.parse_event('player_spawn', player=['team_num'])
        columns = ['user_steamid', 'user_name', 'user_team_num']
        if set(columns).issubset(spawns.columns):
            include(spawns[columns])
    include(info[['steamid', 'name', 'team_number']])
    return roster


if __name__ == '__main__':
    print(json.dumps(players(sys.argv[1])))
