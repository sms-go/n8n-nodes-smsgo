# @orynlabs/n8n-nodes-smsgo

n8n community node for [SMSGo](https://smsgo.com.br): send SMS to Brazilian phone numbers from any n8n workflow — verification codes, order and payment alerts, abandoned-cart reminders and campaigns.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Recipes](#recipes) · [Compatibility](#compatibility)

## Installation

In n8n, go to **Settings → Community Nodes → Install** and enter `@orynlabs/n8n-nodes-smsgo`. See the [n8n community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/).

On n8n 3, the **Install** button only shows for unverified nodes when the instance runs with `N8N_UNVERIFIED_PACKAGES_ENABLED=true`.

## Credentials

1. Create an account at [smsgo.com.br](https://smsgo.com.br) and open **Minha conta → API**.
2. Copy your **SMSGo-key**. Use the key that starts with `test_` while you build the workflow: it runs in sandbox mode, sends nothing and uses no credit, and every message is reported as delivered.
3. In n8n, create an **SMSGo API** credential and paste the key.

The node exchanges the key for an access token and renews it automatically when it expires.

## Operations

| Resource | Operation | What it does |
| --- | --- | --- |
| SMS | Send | Sends one SMS per input item. |
| SMS | Send Batch | Groups every input item into one request (up to 5,000 messages each). Use it for lists and campaigns. |
| SMS | Get | Returns the status of a send, per phone number. |
| Account | Get Balance | Returns the credit balance. |

**SMS Type** picks the route. Use **SMS Token** for verification codes and urgent transactional messages, and **SMS Marketing** for campaigns. Leave it empty to use the account default.

Each SMS costs one credit per segment: 160 characters, or 70 when the text has emoji or special characters.

The SMS API accepts up to 120 send requests per minute per user. When the limit is hit, the node waits for the minute to reset and tries once more (nothing is sent by the refused request). For more than a few dozen recipients, use **Send Batch**.

If a **Send Batch** run fails after earlier batches were accepted, the error lists the IDs of the batches already sent. Do not re-run the whole workflow, or those messages go out twice.

## Recipes

**Checkout events (Hotmart, Kiwify, Eduzz, Yampi, WooCommerce, Shopify…)**
1. Add a **Webhook** node and register its URL in the platform's webhook settings (abandoned cart, Pix generated, purchase approved…).
2. Add an **SMSGo → Send** node. Map **Phone** and **Message** with expressions from the webhook payload, for example `{{ $json.body.buyer.phone }}`. Field names differ by platform: open the webhook output in n8n to find them.

**Verification code**
Generate the code in a **Code** node, send it with **SMSGo → Send** and **SMS Type = SMS Token**, and store it with an expiry in your database.

**Delivery status**
SMSGo posts `sms.status` events, signed with HMAC-SHA256, to the webhook URL set in **Minha conta → API → Webhook**. Point it to an n8n **Webhook** node to react to delivered or failed messages.

## Compatibility

Built with `@n8n/node-cli` 1.6 (n8n nodes API version 1). Requires n8n 1.85 or later.

## Resources

- [SMSGo API documentation](https://doc.smsgo.com.br)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## License

[MIT](LICENSE.md)
