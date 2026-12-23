from app.main import app


def test_retired_discovery_handoff_routes():
    paths = {route.path for route in app.routes}
    for endpoint in ['/ai-discovery/jobs', '/ai-discovery/discover', '/youtube/import', '/youtube/analyze']:
        assert "/api/v1" + endpoint not in paths
