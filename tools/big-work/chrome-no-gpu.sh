#!/bin/bash
# The browser of the journeys without the graphics card (E2E_CHROME), see env.sh.
exec /usr/bin/google-chrome --disable-gpu "$@"
