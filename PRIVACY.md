# Privacy policy: The Advocate

Last updated: 4 December 2026

This policy covers **The Advocate**, an Atlassian Forge app built for Codegeist 2026 by an independent developer: the customer's side of an insurance claim, before a decline, in Jira and Confluence.

## Where your data lives

The app runs entirely on Atlassian Forge ("Runs on Atlassian"). It calls **no outside service**: no servers of our own, no analytics, no tracking, no cookies, no third-party AI. Everything it stores is kept in Atlassian's Forge storage (Forge SQL and the key-value store) for the Atlassian site it is installed on, or in that site's Atlassian Teamwork Graph. We, the developer, have no access to it.

## What the app stores

- The facts a claims handler enters for a case (dates, policy edition, cited clause, decline reason, category, evidence on file, amount claimed, and whether the customer may be vulnerable), the review the app builds from them, and how each argument was answered.
- **Atlassian account IDs** of the people who propose a decline, answer an argument or settle a case, in the case's audit trail, and the Atlassian teams of those people when the independence check reads them from the Teamwork Graph (read at the time, as the person viewing; not stored beyond the check's result).
- The terms index built from the Confluence pages an admin registers (the policy wording and its version history).
- If an organization admin connects "The Advocate case reviews" connector: one Teamwork Graph Document per reviewed case with edition ids, the cited clause, status, overturn risk score and argument counts (no case facts, amounts, names or anything about vulnerability), visible only to the people working the case. It is deleted when its work item is deleted.

## How long it is kept

Data stays in the site's Forge storage while the app is installed. When a site admin uninstalls an app, Atlassian removes its Forge storage according to Atlassian's Forge data retention rules, and the app's Teamwork Graph Documents go with its connector.

## Closed Atlassian accounts

The app does not yet use Atlassian's personal data reporting API, so it does not automatically remove the account ID of a closed Atlassian account from audit trails. A site admin can ask us to help remove it (contact below), or uninstall the app to remove all of its data.

## Who can see what

Only people who can use the app on that Atlassian site, within the permissions Jira and Confluence give them. Teamwork Graph Documents are visible only to the account IDs listed on each Document, re-checked against Jira before each update.

## Contact

Questions or requests: ahadic044@gmail.com
