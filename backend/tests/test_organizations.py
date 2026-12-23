from app.main import app


def test_retired_organizations_routes():
    paths = {route.path for route in app.routes}
    for endpoint in ['/organizations', '/organizations/applications']:
        assert "/api/v1" + endpoint not in paths
