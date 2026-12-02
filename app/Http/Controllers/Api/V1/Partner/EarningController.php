<?php

namespace App\Http\Controllers\Api\V1\Partner;

use App\Http\Controllers\Api\V1\BaseApiController;
use App\Models\PartnerEarning;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class EarningController extends BaseApiController
{
    /**
     * List partner earnings history and current balance
     */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $profile = $user->partnerProfile;

        $query = PartnerEarning::where('partner_id', $user->id)
            ->with(['order:id,order_number,service_id,final_price,total_estimate,completed_at', 'order.service:id,name'])
            ->latest();

        $period = $request->query('period', 'all');
        if ($period === 'today') {
            $query->whereDate('created_at', today());
        } elseif ($period === 'month') {
            $query->whereMonth('created_at', now()->month)
                  ->whereYear('created_at', now()->year);
        }

        $earnings = $query->paginate(20);

        $todayEarnings = PartnerEarning::where('partner_id', $user->id)
            ->where('type', 'earning')
            ->whereDate('created_at', today())
            ->sum('net_amount');

        $monthEarnings = PartnerEarning::where('partner_id', $user->id)
            ->where('type', 'earning')
            ->whereMonth('created_at', now()->month)
            ->whereYear('created_at', now()->year)
            ->sum('net_amount');

        $totalEarnings = PartnerEarning::where('partner_id', $user->id)
            ->where('type', 'earning')
            ->sum('net_amount');

        $totalCommission = PartnerEarning::where('partner_id', $user->id)
            ->where('type', 'earning')
            ->sum('platform_commission');

        return $this->sendSuccess([
            'balance' => $profile ? (float) $profile->balance : 0.0,
            'today_earnings' => (float) $todayEarnings,
            'month_earnings' => (float) $monthEarnings,
            'total_earnings' => (float) $totalEarnings,
            'total_commission_paid' => (float) $totalCommission,
            'is_simulated' => true,
            'history' => $earnings,
        ], 'Rincian penghasilan berhasil dimuat.');
    }
}
