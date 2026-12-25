# Deployment questions

## Standalone renderer registry fallback

Exposure depends on the views the host mounts and the sensitivity of registered metadata. Verify public renderers only display navigation explicitly supplied for the caller.

## Elysia authorization advisories

The relevant plugin and cookie policies are selected by each host. Check resolved versions and host middleware against Elysia 1.4.31 release notes.

## Registration isolation between applications

The arrangement and trust boundaries of independently mounted apps are deployment specific. Inspect isolation of every mounted dashboard and rack in multi-app hosts.

## Scoped create replay key boundaries

It is unclear whether an audited deployment shares a replay store across independently chosen scopes. Check replay-key isolation in the updated implementation and review the host store retention policy.
