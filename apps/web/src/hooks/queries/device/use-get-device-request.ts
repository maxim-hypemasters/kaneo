import { useQuery } from "@tanstack/react-query";
import { getDeviceRequest } from "@/fetchers/device/get-device-request";

export function useGetDeviceRequest(userCode: string, userId: string) {
  return useQuery({
    queryKey: ["device-request", userCode, userId],
    queryFn: () => getDeviceRequest(userCode),
    // The answer changes only through this page's own buttons.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
}
