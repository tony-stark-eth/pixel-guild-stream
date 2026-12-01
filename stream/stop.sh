#!/usr/bin/env bash
# Stop and remove the live stream box.
docker stop -t 15 ccstream-box && docker rm ccstream-box
