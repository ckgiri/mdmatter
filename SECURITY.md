# Security policy

Thank you for helping keep mdmatter and the apps that use it safe.

## Supported versions

Security fixes go into the latest release. Please upgrade to the newest version before reporting.

## Report a vulnerability privately

Please **don't open a public issue** for a vulnerability. Report it through [GitHub's private vulnerability reporting](https://github.com/ckgiri/mdmatter/security/advisories/new), or email **ckgdev@gmail.com**.

Include the mdmatter version, the runtime, the input and the options you used, and what happened. You'll get an acknowledgement, a fix as soon as possible, and credit in the release notes if you'd like.

## What counts as a vulnerability

| Report privately | Open a normal issue |
|---|---|
| Input that changes `Object.prototype` or any object's prototype | Front matter that parses to the wrong data |
| Input that makes mdmatter run code, without an engine you passed | An error message that could be clearer |
| Input that makes parsing hang, take time far beyond its size, crash the process or use memory far beyond its size | Valid YAML or TOML that mdmatter doesn't support |
| Output from `stringify` that reads back as different data in a way an attacker could use | A new option you'd like |
|  | Docs or examples that could be clearer |
