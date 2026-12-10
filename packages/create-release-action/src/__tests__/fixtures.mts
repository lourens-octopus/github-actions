// Sets up and tears down the fixtures for the integration and workflow tests.
//
//   node src/__tests__/fixtures.mts setup     (npm run setup-fixtures)
//   node src/__tests__/fixtures.mts teardown  (npm run teardown-fixtures)
//
// setup creates a Space of the package's own, with two projects that each have
// a one-step deployment process: one for the integration tests and one for the
// workflow and smoke tests, so each creates its project's first release
// whichever runs first. It writes their names to $GITHUB_OUTPUT, or prints them
// as JSON outside Actions. teardown reads them from OCTOPUS_TEST_FIXTURES and
// deletes the Space, which deletes everything in it.
//
// It's .mts because the package is CommonJS, and Node runs it without a build.

import { appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import {
  Client,
  type ClientConfiguration,
  DeploymentProcessRepository,
  LifecycleRepository,
  PackageRequirement,
  ProjectGroupRepository,
  ProjectRepository,
  RunCondition,
  RunConditionForAction,
  SpaceRepository,
  StartTrigger,
} from '@octopusdeploy/api-client';

interface Fixtures {
  space: string;
  integration_project: string;
  workflow_project: string;
}

// Every Octopus Server has this team, and a Space needs a manager.
const ADMINISTRATORS_TEAM = 'teams-administrators';

function clientConfig(): ClientConfiguration {
  const instanceURL = process.env.OCTOPUS_TEST_URL;
  const apiKey = process.env.OCTOPUS_TEST_API_KEY;
  if (!instanceURL || !apiKey) {
    throw new Error('Set OCTOPUS_TEST_URL and OCTOPUS_TEST_API_KEY.');
  }
  return { userAgentApp: 'create-release-action-fixtures', instanceURL, apiKey };
}

async function createProject(client: Client, space: string, name: string): Promise<void> {
  const lifecycle = (await new LifecycleRepository(client, space).list({ take: 1 })).Items[0];
  if (!lifecycle) throw new Error(`Space ${space} has no lifecycle.`);
  const projectGroup = (await new ProjectGroupRepository(client, space).list({ take: 1 })).Items[0];
  if (!projectGroup) throw new Error(`Space ${space} has no project group.`);

  const project = await new ProjectRepository(client, space).create({
    Name: name,
    LifecycleId: lifecycle.Id,
    ProjectGroupId: projectGroup.Id,
  });

  // A release needs a deployment process with at least one step.
  const processes = new DeploymentProcessRepository(client, space);
  const process = await processes.get(project);
  process.Steps = [
    {
      Condition: RunCondition.Success,
      PackageRequirement: PackageRequirement.LetOctopusDecide,
      StartTrigger: StartTrigger.StartAfterPrevious,
      Id: '',
      Name: 'Say hello',
      Properties: { 'Octopus.Action.TargetRoles': 'deploy' },
      Actions: [
        {
          Id: '',
          Name: 'Run a Script',
          ActionType: 'Octopus.Script',
          Notes: null,
          IsDisabled: false,
          CanBeUsedForProjectVersioning: false,
          IsRequired: false,
          WorkerPoolId: null,
          Container: { Image: null, FeedId: null },
          WorkerPoolVariable: '',
          Environments: [],
          ExcludedEnvironments: [],
          Channels: [],
          TenantTags: [],
          Packages: [],
          Condition: RunConditionForAction.Success,
          Properties: {
            'Octopus.Action.RunOnServer': 'false',
            'Octopus.Action.Script.ScriptSource': 'Inline',
            'Octopus.Action.Script.Syntax': 'Bash',
            'Octopus.Action.Script.ScriptBody': "echo 'hello'",
          },
        },
      ],
    },
  ];
  await processes.update(project, process);
}

async function setup(): Promise<void> {
  const client = await Client.create(clientConfig());
  const id = randomBytes(4).toString('hex');
  const fixtures: Fixtures = {
    space: `cra-test-${id}`,
    integration_project: `integration-${id}`,
    workflow_project: `workflow-${id}`,
  };

  await new SpaceRepository(client).create({
    Name: fixtures.space,
    Description: 'create-release-action test fixtures. teardown-fixtures deletes it.',
    IsDefault: false,
    SpaceManagersTeams: [ADMINISTRATORS_TEAM],
    SpaceManagersTeamMembers: [],
  });
  await createProject(client, fixtures.space, fixtures.integration_project);
  await createProject(client, fixtures.space, fixtures.workflow_project);

  const output = process.env.GITHUB_OUTPUT;
  if (output) {
    appendFileSync(
      output,
      Object.entries(fixtures)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(''),
    );
  }
  console.log(JSON.stringify(fixtures));
}

async function teardown(): Promise<void> {
  const fixtures = JSON.parse(process.env.OCTOPUS_TEST_FIXTURES || '{}') as Partial<Fixtures>;
  if (!fixtures.space) {
    console.log('No Space in OCTOPUS_TEST_FIXTURES, so nothing to tear down.');
    return;
  }
  const client = await Client.create(clientConfig());
  const spaces = new SpaceRepository(client);
  const space = (await spaces.list({ partialName: fixtures.space })).Items.find((s) => s.Name === fixtures.space);
  if (!space) {
    console.log(`Space ${fixtures.space} is already gone.`);
    return;
  }
  // Octopus only deletes a Space whose task queue is stopped.
  await spaces.modify({ ...space, TaskQueueStopped: true });
  await spaces.del(space);
  console.log(`Deleted Space ${fixtures.space}.`);
}

const command = process.argv[2];
if (command === 'setup') await setup();
else if (command === 'teardown') await teardown();
else throw new Error(`Usage: node fixtures.mts setup|teardown, got: ${command}`);
