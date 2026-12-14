import { Subscribe } from "@react-rxjs/core"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import React, { useState } from "react"

export const TestWrapper: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [queryClient] = useState(() => new QueryClient())

  return (
    <QueryClientProvider client={queryClient}>
      <React.Suspense fallback={<div>loading children</div>}>
        <Subscribe>{children}</Subscribe>
      </React.Suspense>
    </QueryClientProvider>
  )
}
