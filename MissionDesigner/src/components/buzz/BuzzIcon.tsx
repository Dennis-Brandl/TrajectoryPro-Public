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

import { cn } from '@mission/ui'

/**
 * The Buzz figure: black line art on a clear background (public/buzz-icon.png),
 * turned to white lines in the dark theme.
 */
export function BuzzIcon({ className, alt = 'Buzz' }: { className?: string; alt?: string }) {
  return <img src="/buzz-icon.png" alt={alt} className={cn('dark:invert', className)} />
}
