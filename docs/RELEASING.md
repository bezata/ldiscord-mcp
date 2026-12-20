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

## First release

The [trusted publisher command](https://docs.npmjs.com/cli/v11/commands/npm-trust/) requires an existing npm package. For a new package, a maintainer with two-factor authentication can stage the reviewed archive locally. **First staging publicly registers a placeholder at version `0.0.0-stage`.** Obtain approval for that public action first. The contents of the staged version remain pending until approval. See [npm staged publishing](https://docs.npmjs.com/staged-publishing/).

Confirm the account with `npm whoami --registry=https://registry.npmjs.org/`. Check the package name on npm again immediately before staging. If another publisher controls it, stop. Use the exact file reviewed above.

```sh
npm stage publish "$file" --ignore-scripts --access public --registry=https://registry.npmjs.org/
```

Follow the review process below before approving. No access token belongs in this repository or a GitHub Actions secret for this workflow.

## Configure trusted publishing for later releases

1. Protect `main` and create a [GitHub deployment environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) named `npm`. Restrict it to the `main` branch and configure required reviewers where available.
2. Configure the [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) against the repository below. Grant staging access only. Leave direct publication and dist-tag management disabled. Use the workflow filename alone.
3. Create this trust when ready to use it. npm requires the first successful publish within two days of configuration. Check the publisher status in npm if the configuration expires.

```sh
npm trust github ldiscord-mcp --repo bezata/ldiscord-mcp --file release.yml --environment npm --allow-stage-publish
npm trust list ldiscord-mcp
```

## Run a release from GitHub Actions

Open **Actions → Release → Run workflow** on `main` at the reviewed commit. Enter a stable version such as `0.1.0` without a leading `v`. Leave **stage_npm** off for a rehearsal. Pushes, tags and pull requests cannot trigger this workflow.

- The workflow runs the [CI matrix](https://github.com/bezata/ldiscord-mcp/blob/main/.github/workflows/ci.yml) and builds one desktop bundle per runner. A separate Linux job verifies the archive, rehearses npm staging and records the source commit and SHA-256. Artifacts expire after seven days.
- For an approved npm submission, dispatch [Release](https://github.com/bezata/ldiscord-mcp/actions/workflows/release.yml) with **stage_npm** enabled. Review that run's artifacts and digest before approving the environment. The staging job checks the uploaded bytes against the digest and requests a short-lived OIDC credential. It has no checkout or build step.
- The workflow ends at staging. The maintainer approves the package in npm separately. Review the candidate from the exact run being staged since dispatching again creates a new build.

## Review and approve

Set `VERSION` to the version under review and `STAGE_ID` to the stage ID returned by npm. In a clean directory, inspect the metadata and download the candidate. Compare its SHA-256 with the reviewed local archive or the digest in that GitHub Actions run's summary.

```sh
npm stage list ldiscord-mcp
npm stage view "$STAGE_ID"
npm stage download "$STAGE_ID"
shasum -a 256 "ldiscord-mcp-$VERSION-$STAGE_ID.tgz"
```

Verify the package name, stable version, `latest` tag, source commit and digest. Reject any mismatch with `npm stage reject "$STAGE_ID"`. Approval with `npm stage approve "$STAGE_ID"` makes the version public and requires two-factor authentication. Recheck the published metadata with `npm view "ldiscord-mcp@$VERSION" version dist.integrity repository.url`.

Create the GitHub release at the verified commit, tag it `v$VERSION` and attach the reviewed bundles and checksums. Once the npm package, GitHub release and CI are public, run `bun run badges:live` and review the README diff. npm publication does not register this server in any MCP directory.
