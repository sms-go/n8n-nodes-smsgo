import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type JsonObject,
	type IExecuteFunctions,
	type IHttpRequestMethods,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
	sleep,
} from 'n8n-workflow';

const BASE_URL = 'https://api.smsgo.com.br';
// Limit of POST /v1/sms/send/multiple.
const MAX_BATCH = 5000;

function httpStatus(error: unknown): string {
	const e = error as {
		httpCode?: string | null;
		statusCode?: number;
		response?: { status?: number };
	};
	return String(e.httpCode ?? e.response?.status ?? e.statusCode ?? '');
}

async function smsGoRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
): Promise<IDataObject> {
	const options = { method, url: `${BASE_URL}${path}`, body, json: true };
	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'smsGoApi',
			options,
		)) as IDataObject;
	} catch (error) {
		if (httpStatus(error) !== '429') throw new NodeApiError(this.getNode(), error as JsonObject);
	}
	// 429 means nothing was sent: wait for the 60 s window to reset and try once more.
	await sleep(61_000);
	return (await this.helpers.httpRequestWithAuthentication.call(
		this,
		'smsGoApi',
		options,
	)) as IDataObject;
}

function asNodeError(
	this: IExecuteFunctions,
	error: unknown,
	itemIndex?: number,
): NodeApiError | NodeOperationError {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) return error;
	return new NodeApiError(this.getNode(), error as JsonObject, { itemIndex });
}

function errorJson(error: NodeApiError | NodeOperationError): IDataObject {
	return { error: error.message, description: error.description ?? undefined };
}

const smsTypeField = {
	displayName: 'SMS Type Name or ID',
	name: 'smsTypeId',
	type: 'options' as const,
	typeOptions: { loadOptionsMethod: 'getSmsTypes' },
	default: '',
	description:
		'Route for the message. Use the token type for verification codes. Leave empty for the account default. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

export class SmsGo implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'SMSGo',
		name: 'smsGo',
		icon: { light: 'file:../../icons/smsgo.svg', dark: 'file:../../icons/smsgo.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send SMS to Brazilian phone numbers with SMSGo',
		defaults: { name: 'SMSGo' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'smsGoApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'SMS', value: 'sms' },
					{ name: 'Account', value: 'account' },
				],
				default: 'sms',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['sms'] } },
				options: [
					{
						name: 'Send',
						value: 'send',
						action: 'Send an SMS',
						description: 'Send one SMS per input item',
					},
					{
						name: 'Send Batch',
						value: 'sendBatch',
						action: 'Send SMS to all input items in one batch',
						description: 'Group every input item into batch requests of up to 5,000 messages',
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get a send',
						description: 'Get the status of a send',
					},
				],
				default: 'send',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{
						name: 'Get Balance',
						value: 'getBalance',
						action: 'Get the account balance',
					},
				],
				default: 'getBalance',
			},
			{
				displayName: 'Phone',
				name: 'phone',
				type: 'string',
				default: '',
				required: true,
				placeholder: '+5511999990000',
				displayOptions: { show: { resource: ['sms'], operation: ['send', 'sendBatch'] } },
				description: 'Brazilian mobile number with country and area code',
			},
			{
				displayName: 'Message',
				name: 'message',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: { show: { resource: ['sms'], operation: ['send', 'sendBatch'] } },
				description:
					'Text of the SMS. Each 160 characters (70 with emoji or special characters) count as one segment.',
			},
			{
				...smsTypeField,
				displayOptions: { show: { resource: ['sms'], operation: ['send', 'sendBatch'] } },
			},
			{
				displayName: 'Send ID',
				name: 'sendId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['sms'], operation: ['get'] } },
				description: 'The ID returned when the SMS was sent',
			},
		],
	};

	methods = {
		loadOptions: {
			async getSmsTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const response = await smsGoRequest.call(this, 'GET', '/v1/sms-types');
				const types = (response.data as IDataObject[]) ?? [];
				return [
					{ name: 'Account Default', value: '' },
					...types.map((type) => ({
						name: String(type.label ?? type.name),
						value: Number(type.id),
						description: type.description ? String(type.description) : undefined,
					})),
				];
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const returnData: INodeExecutionData[] = [];

		if (resource === 'sms' && operation === 'sendBatch') {
			// The API takes one route per request, so items are grouped by SMS type.
			const groups = new Map<string, { messages: IDataObject[]; itemIndexes: number[] }>();
			for (let i = 0; i < items.length; i++) {
				try {
					const smsTypeId = String(this.getNodeParameter('smsTypeId', i, ''));
					const message: IDataObject = {
						phone: this.getNodeParameter('phone', i) as string,
						message: this.getNodeParameter('message', i) as string,
					};
					const group = groups.get(smsTypeId) ?? { messages: [], itemIndexes: [] };
					group.messages.push(message);
					group.itemIndexes.push(i);
					groups.set(smsTypeId, group);
				} catch (error) {
					const nodeError = asNodeError.call(this, error, i);
					if (!this.continueOnFail()) throw nodeError;
					returnData.push({ json: errorJson(nodeError), pairedItem: { item: i } });
				}
			}

			const acceptedSendIds: string[] = [];
			for (const [smsTypeId, group] of groups) {
				for (let start = 0; start < group.messages.length; start += MAX_BATCH) {
					const body: IDataObject = { messages: group.messages.slice(start, start + MAX_BATCH) };
					if (smsTypeId) body.sms_type_id = Number(smsTypeId);
					const pairedItem = group.itemIndexes
						.slice(start, start + MAX_BATCH)
						.map((item) => ({ item }));
					try {
						const response = await smsGoRequest.call(this, 'POST', '/v1/sms/send/multiple', body);
						if (response.id) acceptedSendIds.push(String(response.id));
						returnData.push({ json: response, pairedItem });
					} catch (error) {
						const nodeError = asNodeError.call(this, error);
						if (!this.continueOnFail()) {
							// Earlier batches were already sent and charged: say so, or a retry sends them twice.
							if (acceptedSendIds.length) {
								nodeError.description = [
									nodeError.description,
									`Batches already sent before this one, do not resend them: ${acceptedSendIds.join(', ')}.`,
								]
									.filter(Boolean)
									.join(' — ');
							}
							throw nodeError;
						}
						returnData.push({ json: errorJson(nodeError), pairedItem });
					}
				}
			}
			return [returnData];
		}

		for (let i = 0; i < items.length; i++) {
			try {
				let response: IDataObject;
				if (resource === 'account' && operation === 'getBalance') {
					response = await smsGoRequest.call(this, 'GET', '/v1/account/balance');
				} else if (resource === 'sms' && operation === 'get') {
					const sendId = encodeURIComponent(this.getNodeParameter('sendId', i) as string);
					response = await smsGoRequest.call(this, 'GET', `/v1/sms/${sendId}/show`);
				} else if (resource === 'sms' && operation === 'send') {
					const body: IDataObject = {
						phone: this.getNodeParameter('phone', i) as string,
						message: this.getNodeParameter('message', i) as string,
					};
					const smsTypeId = this.getNodeParameter('smsTypeId', i, '');
					if (smsTypeId !== '') body.sms_type_id = Number(smsTypeId);
					response = await smsGoRequest.call(this, 'POST', '/v1/sms/send/single', body);
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`The operation "${operation}" is not supported for "${resource}"`,
						{ itemIndex: i },
					);
				}
				returnData.push({ json: response, pairedItem: { item: i } });
			} catch (error) {
				const nodeError = asNodeError.call(this, error, i);
				if (!this.continueOnFail()) throw nodeError;
				returnData.push({ json: errorJson(nodeError), pairedItem: { item: i } });
			}
		}
		return [returnData];
	}
}
