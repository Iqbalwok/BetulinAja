<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Api\V1\BaseApiController;
use App\Models\Order;
use App\Models\PartnerProfile;
use App\Models\ServiceCategory;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class DashboardController extends BaseApiController
{
    /**
     * Get platform statistics for Admin
     */
    public function index(): JsonResponse
    {
        $totalCustomers = User::where('role', 'customer')->count();
        $totalPartners = User::where('role', 'partner')->count();
        $pendingPartners = PartnerProfile::where('verification_status', 'pending')->count();
        $verifiedPartners = PartnerProfile::where('verification_status', 'verified')->count();

        $totalOrders = Order::count();
        $completedOrders = Order::where('status', 'completed')->count();
        $activeOrders = Order::whereNotIn('status', ['completed', 'cancelled'])->count();
        $cancelledOrders = Order::where('status', 'cancelled')->count();

        $totalGrossRevenue = Order::where('status', 'completed')->sum('final_price');
        $totalPlatformCommission = Order::where('status', 'completed')->sum('platform_commission');
        $totalPartnerPayouts = Order::where('status', 'completed')->sum('partner_earning');

        $recentOrders = Order::with(['customer:id,name,phone', 'partner:id,name', 'service:id,name'])
            ->latest()
            ->limit(5)
            ->get();

        // Last 7 days trend
        $last7Days = [];
        for ($i = 6; $i >= 0; $i--) {
            $date = now()->subDays($i)->toDateString();
            $last7Days[] = [
                'date' => now()->subDays($i)->format('d M'),
                'completed' => Order::whereDate('created_at', $date)->where('status', '!=', 'cancelled')->count(),
                'cancelled' => Order::whereDate('created_at', $date)->where('status', 'cancelled')->count(),
            ];
        }

        // Category distribution
        $categoryDist = ServiceCategory::query()
            ->leftJoin('services', 'service_categories.id', '=', 'services.category_id')
            ->leftJoin('orders', 'services.id', '=', 'orders.service_id')
            ->select('service_categories.name', DB::raw('COUNT(orders.id) as orders_count'))
            ->groupBy('service_categories.id', 'service_categories.name')
            ->orderByDesc('orders_count')
            ->limit(6)
            ->get();

        return $this->sendSuccess([
            'users' => [
                'customers' => $totalCustomers,
                'partners' => $totalPartners,
                'pending_partners' => $pendingPartners,
                'verified_partners' => $verifiedPartners,
            ],
            'orders' => [
                'total' => $totalOrders,
                'completed' => $completedOrders,
                'active' => $activeOrders,
                'cancelled' => $cancelledOrders,
            ],
            'financials' => [
                'gross_revenue' => (float) $totalGrossRevenue,
                'platform_commission' => (float) $totalPlatformCommission,
                'partner_payouts' => (float) $totalPartnerPayouts,
                'currency' => 'IDR',
            ],
            'recent_orders' => $recentOrders,
            'orders_last_7_days' => $last7Days,
            'category_distribution' => $categoryDist,
        ], 'Dashboard admin berhasil dimuat.');
    }
}
