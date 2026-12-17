import copy
import unittest

from pipeline import PUBLIC, catalog, check_assets, read_glb, validate


class RoomTests(unittest.TestCase):
    def setUp(self):
        self.room = read_glb(PUBLIC / "executive/room.glb")

    def test_reference(self):
        validate(self.room)
        check_assets(PUBLIC / "executive")

    def test_invalid_contract(self):
        for change in ("missing", "duplicate", "parent", "scale", "path"):
            with self.subTest(change=change), self.assertRaises(ValueError):
                room = copy.deepcopy(self.room)
                nodes = room["nodes"]
                by_name = {node["name"]: node for node in nodes}
                if change == "missing":
                    by_name["Chair"]["name"] = "Other"
                elif change == "duplicate":
                    by_name["Window"]["name"] = "Focus"
                elif change == "parent":
                    by_name["Lever"]["children"].remove(nodes.index(by_name["Handle"]))
                elif change == "scale":
                    by_name["Door"]["scale"] = [2, 1, 1]
                else:
                    by_name["Seat"]["translation"][2] = -1
                validate(room)

    def test_catalog(self):
        ts, go = catalog([("executive", "Executive Prestige"), ("test-room", "Test")])
        for source in (ts, go):
            self.assertLess(source.index("executive-3d"), source.index("test-room-3d"))
        self.assertIn("/rooms/test-room/", ts)

    def test_external_texture(self):
        self.room["images"][0]["uri"] = "outside.png"
        with self.assertRaises(ValueError):
            validate(self.room)

    def test_invalid_metadata(self):
        from pipeline import metadata

        for bad in (
            {"title": "", "enabled": True},
            {"title": "Test", "enabled": "false"},
        ):
            with self.assertRaises(ValueError):
                metadata(bad)
