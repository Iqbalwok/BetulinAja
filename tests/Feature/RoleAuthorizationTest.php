<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RoleAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    public function test_customer_cannot_access_partner_endpoints(): void
    {
        $customer = User::factory()->customer()->create();

        $response = $this->actingAs($customer, 'sanctum')->getJson('/api/v1/partner/dashboard');

        $response->assertStatus(403);
    }

    public function test_partner_cannot_access_admin_endpoints(): void
    {
        $partner = User::factory()->partner()->create();

        $response = $this->actingAs($partner, 'sanctum')->getJson('/api/v1/admin/dashboard');

        $response->assertStatus(403);
    }

    public function test_admin_can_access_admin_endpoints(): void
    {
        $admin = User::factory()->admin()->create();

        $response = $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/dashboard');

        $response->assertStatus(200)
            ->assertJson(['success' => true])
            ->assertJsonStructure([
                'data' => [
                    'users',
                    'orders',
                    'financials',
                    'orders_last_7_days',
                    'category_distribution',
                    'recent_orders',
                ],
            ]);
    }

    public function test_admin_can_create_category_and_service_while_customer_cannot(): void
    {
        $customer = User::factory()->customer()->create();
        $this->actingAs($customer, 'sanctum')
            ->postJson('/api/v1/admin/categories', ['name' => 'Test Cat'])
            ->assertStatus(403);

        $admin = User::factory()->admin()->create();
        $catRes = $this->actingAs($admin, 'sanctum')
            ->postJson('/api/v1/admin/categories', [
                'name' => 'Kelistrikan Darurat',
                'description' => 'Perbaikan korsleting',
                'icon' => 'bi-lightning',
            ]);
        $catRes->assertStatus(201)->assertJsonPath('success', true);
        $catId = $catRes->json('data.id');

        $srvRes = $this->actingAs($admin, 'sanctum')
            ->postJson('/api/v1/admin/services', [
                'category_id' => $catId,
                'name' => 'Cek MCB Panel',
                'base_price' => 110000,
                'estimated_duration' => '60 menit',
            ]);
        $srvRes->assertStatus(201)->assertJsonPath('success', true);
        $srvId = $srvRes->json('data.id');

        $this->actingAs($admin, 'sanctum')
            ->deleteJson("/api/v1/admin/services/{$srvId}")
            ->assertStatus(200);
    }
}
