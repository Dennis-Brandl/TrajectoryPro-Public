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

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@mission/ui'
import { usePrincipal } from '@/stores/principalStore'
import { AllBuzzJobs, MyBuzzJobs } from './BuzzJobList'
import { BuzzPageFrame } from './BuzzPageFrame'

/** "My Buzz drafts": the jobs this author started. An administrator also gets "All jobs". */
export function BuzzJobsPage() {
  const principal = usePrincipal()
  return (
    <BuzzPageFrame title="My Buzz drafts">
      {principal?.isAdministrator ? (
        <Tabs defaultValue="mine" className="p-4">
          <TabsList>
            <TabsTrigger value="mine">My Buzz drafts</TabsTrigger>
            <TabsTrigger value="all">All jobs</TabsTrigger>
          </TabsList>
          <TabsContent value="mine">
            <MyBuzzJobs />
          </TabsContent>
          <TabsContent value="all">
            <AllBuzzJobs />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="p-4">
          <MyBuzzJobs />
        </div>
      )}
    </BuzzPageFrame>
  )
}
