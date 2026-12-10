import { createReleaseFromInputs } from '../../api-wrapper';
import { Client, ClientConfiguration, Logger } from '@octopusdeploy/api-client';
import { CaptureOutput } from '../test-helpers';
import { InputParameters } from '../../input-parameters';

// Runs against the Octopus Server at OCTOPUS_TEST_URL, in the Space and project
// that `npm run setup-fixtures` created and passed in OCTOPUS_TEST_FIXTURES.
// CI does both. To run them locally, start a server, set OCTOPUS_TEST_URL and
// OCTOPUS_TEST_API_KEY, and set OCTOPUS_TEST_FIXTURES to setup-fixtures' output.

const fixtures = JSON.parse(process.env.OCTOPUS_TEST_FIXTURES || '{}') as {
  space?: string;
  integration_project?: string;
};

describe('integration tests', () => {
  const instanceURL = process.env.OCTOPUS_TEST_URL;
  const apiKey = process.env.OCTOPUS_TEST_API_KEY;

  beforeAll(() => {
    if (!instanceURL || !apiKey || !fixtures.space || !fixtures.integration_project) {
      throw new Error(
        'Set OCTOPUS_TEST_URL, OCTOPUS_TEST_API_KEY and OCTOPUS_TEST_FIXTURES (from npm run setup-fixtures).',
      );
    }
  });

  test('can create a release', async () => {
    const output = new CaptureOutput();

    const logger: Logger = {
      debug: (message) => output.debug(message),
      info: (message) => output.info(message),
      warn: (message) => output.warn(message),
      error: (message, err) => {
        if (err !== undefined) {
          output.error(err.message);
        } else {
          output.error(message);
        }
      },
    };

    const config: ClientConfiguration = {
      userAgentApp: 'test',
      instanceURL: instanceURL as string,
      apiKey: apiKey as string,
      logging: logger,
    };
    const parameters: InputParameters = {
      server: config.instanceURL,
      apiKey: config.apiKey,
      space: fixtures.space as string,
      project: fixtures.integration_project as string,
      ignoreExisting: false,
    };

    const client = await Client.create(config);

    const result = await createReleaseFromInputs(client, parameters);

    // The project's first release, so it's always 0.0.1
    expect(result).toEqual('0.0.1');

    expect(output.getAllMessages()).toContain('[INFO] 🐙 Creating a release in Octopus Deploy...');
    expect(output.getAllMessages()).toContain('[INFO] 🎉 Release 0.0.1 created successfully!');
  });
});
