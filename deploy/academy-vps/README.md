# Academy VPS deployment

GitHub Actions runs the Academy checks on pull requests and again before deploying `main`. These checks cover lint, types, tests, formatting, the production build, and mobile checkout navigation. The deployment builds the `linux/amd64` image and tests its migrations, storefront, and anonymous access against temporary PostgreSQL before publishing an Academy prerelease. The VPS pulls the release for the current `main` commit over HTTPS and checks its SHA-256 digest. Database and provider credentials live in `.env.app` on the VPS.

Install the deployment timer once as root on the Academy VPS. Copy `deploy-main.sh` and the two systemd unit files from a reviewed commit. Run these commands from the directory containing those copies.

```sh
install -D -m 0755 deploy-main.sh /usr/local/libexec/academy-vps-deploy
install -m 0644 academy-vps-deploy.service academy-vps-deploy.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now academy-vps-deploy.timer
journalctl -u academy-vps-deploy.service -n 40 --no-pager
```

The service applies the Academy migrations, verifies its database, and replaces only the `app` service in `/opt/indianxtrade-academy`. Keep migrations compatible with the previous app image so it can continue running during an update and after a container rollback. A failed container health check restores the previous image and holds that revision. After fixing the cause, merge a new revision, or clear `/var/lib/academy-vps-deploy/rejected-revision` and start the service to retry that exact release.
