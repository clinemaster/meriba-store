from .settings import *

EXPECTED_DB = "meriba_pytest_20261031"
EXPECTED_USER = "meriba_pytest_runner"
EXPECTED_PORT = "5433"

if (
    DATABASES["default"]["NAME"] != EXPECTED_DB
    or DATABASES["default"]["USER"] != EXPECTED_USER
    or str(DATABASES["default"]["PORT"]) != EXPECTED_PORT
    or DATABASES["default"]["HOST"] != "/var/run/postgresql"
):
    raise RuntimeError(
        "SAFETY CHECK FAILED: Unexpected pytest database configuration."
    )

DATABASES["default"]["TEST"] = {
    "NAME": EXPECTED_DB,
}

DATABASES["default"]["CONN_MAX_AGE"] = 0
