import type {
	IAuthenticateGeneric,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestHelper,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class SmsGoApi implements ICredentialType {
	name = 'smsGoApi';

	displayName = 'SMSGo API';

	icon: Icon = { light: 'file:../icons/smsgo.svg', dark: 'file:../icons/smsgo.dark.svg' };

	documentationUrl = 'https://github.com/sms-go/n8n-nodes-smsgo#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'The SMSGo-key from your SMSGo dashboard (Minha conta → API). A key starting with test_ runs in sandbox mode: nothing is sent and no credit is used.',
		},
		{
			// The API only accepts Bearer tokens; the key is exchanged for one (valid 48h) and refreshed on 401.
			displayName: 'Access Token',
			name: 'accessToken',
			type: 'hidden',
			typeOptions: { expirable: true, password: true },
			default: '',
		},
	];

	async preAuthentication(this: IHttpRequestHelper, credentials: ICredentialDataDecryptedObject) {
		const response = (await this.helpers.httpRequest({
			method: 'GET',
			url: 'https://api.smsgo.com.br/v1/auth/token',
			headers: { 'SMSGo-key': credentials.apiKey as string },
			json: true,
		})) as { token: string };
		return { accessToken: response.token };
	}

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.accessToken}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.smsgo.com.br',
			url: '/v1/account/balance',
			method: 'GET',
		},
	};
}
