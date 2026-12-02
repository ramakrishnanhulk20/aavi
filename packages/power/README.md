# Aavi power for Kiro

Aavi tells a family what their city's public record says about the lead water pipe at their address, even when the city lists the pipe as unknown. This power lets your Kiro agent ask Aavi for you.

A record is not a water test. It covers the service line only. Paint dust is often the bigger lead route for children.

## Tools

- `lookup_address`: gives the utility's own record for one US street address, with the matched address, the source and the record's date. When the address could match more than one home, it asks for confirmation and you call it again with `confirm`.
- `city_stats`: gives the counts a city has published for its service line inventory, such as lead, galvanized, unknown and non-lead lines, and the unknown share.

The skill in `skills/aavi-lookup/SKILL.md` tells the agent when to use each tool and how to word the answer.

## Install

1. Open the Powers panel in Kiro.
2. Choose Add Custom Power.
3. Choose Import power from a repository URL.
4. Enter `https://github.com/ramakrishnanhulk20/aavi/tree/main/packages/power`.

The server is one file and runs with plain `node` 22 or newer. Nothing else needs to be installed.

## Where your address goes

The address you type is sent to `aavi.vercel.app`. That site asks the Census geocoder and the city's own server about it. Aavi keeps no address.

## Privacy

Read the full [threat model](https://github.com/ramakrishnanhulk20/aavi/blob/main/docs/security/threat-model.md) for what Aavi logs, stores and sends.

## Support

Open an issue on [GitHub](https://github.com/ramakrishnanhulk20/aavi).
