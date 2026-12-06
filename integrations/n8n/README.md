# SEO Fix Kit for n8n

Community nodes that connect SEO Fix Kit to n8n.

- **SEO Fix Kit Trigger** starts a workflow when an audit finishes or fails, a page breaks, search clicks drop, a fix comes back or any other SEO Fix Kit event happens. It subscribes its own webhook when the workflow is activated and removes it when the workflow is deactivated. Every delivery is checked against its signing secret.
- **SEO Fix Kit** starts an audit, reads an audit and its issues, or finds the latest audit of a site. It also works as a tool for n8n AI agents.

## Install

In n8n, open **Settings, Community Nodes, Install** and enter `n8n-nodes-seofixkit`.

## Credentials

In SEO Fix Kit, open **Account, API** and create a key. In n8n, add an **SEO Fix Kit API** credential and paste the key.

## Publish

```sh
cd integrations/n8n
npm publish
```

Then submit the package for verification in the n8n Creator Portal.
