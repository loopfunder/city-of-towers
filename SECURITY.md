# Security

Every pull request to this repository is treated as hostile. The checks are
designed so that a pull request cannot:

- make `desk-check` pass for a file that breaks the rules (forge a pass);
- run its own code on the GitHub Actions runner outside the sandbox;
- read any secret (the check has none) or write to the repository;
- change the checker, the workflows, the desk files or the tests.

## Reporting a problem

If you find a way to do any of the above, **report it privately**. Do not open
a public issue or a pull request that demonstrates it, because pull requests
are public the moment they are opened.

1. Use GitHub's private vulnerability reporting on this repository
   ("Security" tab, then "Report a vulnerability"), or
2. contact the project creator, `@msanchezgrice`, directly.

Include the exact file name, file contents and pull request title you would
use, and what you expected to happen. A minimal reproduction in a fork is
ideal; please keep the fork private or delete it after reporting.

## Scope

In scope: `.github/workflows/`, `tools/`, `desk/project.json`, and anything
those run. Out of scope: the content of merged files (report those as a normal
issue), and GitHub itself.
