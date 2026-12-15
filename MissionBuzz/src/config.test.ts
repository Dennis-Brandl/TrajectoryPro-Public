// Copyright 2026 Dennis L. Brandl
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.ts';

describe('service settings', () => {
  it('has no shared secret unless one is given, and listens on this machine only', () => {
    expect(loadConfig({})).toMatchObject({ sharedSecret: undefined, port: 8787, host: '127.0.0.1' });
    expect(loadConfig({ BUZZ_SHARED_SECRET: '' }).sharedSecret).toBeUndefined();
  });
  it('reads the secret, the port and the address', () => {
    expect(loadConfig({ BUZZ_SHARED_SECRET: ' s3cret ', BUZZ_PORT: '9000', BUZZ_HOST: '0.0.0.0' })).toMatchObject({ sharedSecret: 's3cret', port: 9000, host: '0.0.0.0' });
    expect(loadConfig({ BUZZ_PORT: 'http' }).port).toBe(8787);
    expect(loadConfig({ BUZZ_PORT: '70000' }).port).toBe(8787);
  });
});
