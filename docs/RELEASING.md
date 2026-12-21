# Releasing ldiscord-mcp

**Preparation is separate from publication.** A local package, a successful CI run and an acknowledged subscription each answer different questions. Confirm the shared Discord application is eligible for the intended users before distributing it. [Discord limits unapproved RPC apps to testers](https://docs.discord.com/developers/topics/rpc#restrictions) and [restricts the RPC and notification scopes](https://docs.discord.com/developers/topics/oauth2). Record which features were verified with live accounts and which were tested only with fixtures. Keep user data out of release notes.

## Build and review locally

Use a clean checkout with Node.js 24 or newer, Bun 1.4.5 and npm 11.15.0 or newer for staged publishing. Update the version in `package.json`, `server.json`, `manifest.json`, the changelog and versioned examples together. Confirm the repository and package name belong to the intended publisher.

```sh
bun install --frozen-lockfile
bun run inventory
bun run check
bun run smoke
bun run verify:package
VERSION=$(node -p "require('./package.json').version")
file="./ldiscord-mcp-$VERSION.tgz"
tar -tzf "$file"
shasum -a 256 "$file"
npm stage publish "$file" --dry-run --ignore-scripts --access public --registry=https://registry.npmjs.org/
```

Review the [test coverage](TESTING.md) and the packed files. Verify the license and dependency notices. Exclude credentials, real settings, local research, private identifiers and proprietary Discord SDK binaries. Retain the SHA-256 and source commit alongside the candidate. To recheck an existing archive, use `bun run verify:package "$file"`.

For a desktop extension on the current host, run `bun run bundle:mcpb` with `zip` and `unzip` installed. Match the bundle to the host OS and architecture. Verify each target on that platform before announcing support.

## Verification before publication

Keep `VT_API_KEY` in GitHub Actions secrets. Use the [official account page](https://www.virustotal.com/gui/my-apikey) and check the [license and quota](https://docs.virustotal.com/reference/public-vs-premium-api) for the intended use. Only public release files may be submitted. The scanner sends requests at least 16 seconds apart and backs off on rate limits. If other projects share the quota, run their scans separately.

Run [Release](https://github.com/bezata/ldiscord-mcp/actions/workflows/release.yml) on the reviewed `main` commit with the stable package version, without a leading `v`.

| Selection | Result |
| --- | --- |
| Neither option | CI, isolated Docker discovery, clean installs, staging dry run, and offline comparisons. Nothing submitted to VirusTotal or npm for publication. |
| `scan_only` | Verify the same files, then scan and retain `verified-release-<attempt>` for seven days. |
| `stage_npm` alone | Scan and verify the files before requesting the protected npm deployment. |

The scanner requires one npm archive and the macOS arm64 and Linux x64 MCPB files from this run. It checks the file lists and compares the CLI, HTTP and stdio entry points across all three archives. It submits those three entry points and the three archives individually. The bundled native modules stay inside the desktop packages.

Each report must be complete, have engine results, match the local SHA-256 and contain zero malicious and suspicious verdicts. An absent key, missing file, incomplete scan or detection stops staging. Investigate the report and rebuild after resolving any problem. Never upload a local profile, credentials, identifiers, chat history or a user database. Never substitute a rebuild for a verified archive.

## Configure trusted publishing for later releases

1. Protect `main` and create a [GitHub deployment environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) named `npm`. Restrict it to the `main` branch and configure required reviewers where available.
2. Configure the [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) against the repository below. Grant staging access only. Leave direct publication and dist-tag management disabled. Use the workflow filename alone.
3. Create this trust when ready to use it. npm requires the first successful publish within two days of configuration. Check the publisher status in npm if the configuration expires.

```sh
npm trust github ldiscord-mcp --repo bezata/ldiscord-mcp --file release.yml --environment npm --allow-stage-publish
npm trust list ldiscord-mcp
```

## Stage the verified candidate

The staging job verifies the exact artifact and digest and uses a short-lived OIDC credential. It has no checkout or build step. Review the release summary and environment request before approving. If using local staging with maintainer authentication, download the successful scan-only run’s `verified-release-<attempt>` artifact, enter that directory and check all six individual reports in `virustotal.json` first.

```sh
shasum -a 256 -c SHA256SUMS
npm whoami --registry=https://registry.npmjs.org/
npm stage publish "./ldiscord-mcp-$VERSION.tgz" --ignore-scripts --access public --registry=https://registry.npmjs.org/
```

## Review and approve

Set `VERSION` to the version under review and `STAGE_ID` to the stage ID returned by npm. In a clean directory, inspect the metadata and download the candidate. Compare its SHA-256 with the reviewed local archive or the digest in that GitHub Actions run's summary.

```sh
npm stage list ldiscord-mcp
npm stage view "$STAGE_ID"
npm stage download "$STAGE_ID"
shasum -a 256 "ldiscord-mcp-$VERSION-$STAGE_ID.tgz"
```

Verify the package name, stable version, `latest` tag, source commit and digest. Reject any mismatch with `npm stage reject "$STAGE_ID"`. Approval with `npm stage approve "$STAGE_ID"` makes the version public and requires two-factor authentication. Recheck the published metadata with `npm view "ldiscord-mcp@$VERSION" version dist.integrity repository.url`.

## Publish the verified files

Run [Publish reviewed GitHub release](https://github.com/bezata/ldiscord-mcp/actions/workflows/github-release.yml) on the same `main` commit with the original Release run ID. It compares the public npm tarball byte for byte, verifies all three asset checksums, and creates the version tag and release with individual report links, checksums and a Shields endpoint file. Existing tags stop publication. Download the published files again and verify `SHA256SUMS`.

Shields cannot read the GitHub release download URL directly. After publication, the workflow compares the latest release's badge file against the scanned copy and mirrors it to the [release-badges branch](https://github.com/bezata/ldiscord-mcp/tree/release-badges). Keep this branch separate from `main`. If the mirror fails after publication, compare the two files and restore only the exact `virustotal-badge.json` from that verified release. Do not recreate the tag.

Run **MCP Registry** on `main` with the same version. It verifies the release and package identity before publishing via GitHub OIDC and reading back the public record. Sync the existing Glama listing and review the Docker build and discovery results. Show a directory or scan badge only once the public destination works.
