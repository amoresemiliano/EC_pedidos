<?php
require_once 'db_connect.php';
require_once 'auth.php';

$method = $_SERVER['REQUEST_METHOD'];
$user = requireAppUser($pdo, $method === 'PUT' || $method === 'DELETE');
$data = getJsonInput();

$pricesAvailable = schemaColumnAvailable($pdo, 'order_items', 'unit_price');
function validateOrderCatalog($pdo, $data, $editing = false) {
    $providerId = filter_var($data['provider_id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if (!$providerId || !is_array($data['items']) || !$data['items']) {
        jsonResponse(['error' => 'Selecciona un proveedor y productos válidos.'], 400);
    }
    $providerActive = catalogStatusAvailable($pdo, 'providers') ? ' AND is_active = 1' : '';
    $stmt = $pdo->prepare('SELECT name FROM providers WHERE id = ?' . $providerActive);
    $stmt->execute([$providerId]);
    $provider = $stmt->fetch();
    if (!$provider) jsonResponse(['error' => 'El proveedor no está activo.'], 409);
    $productActive = catalogStatusAvailable($pdo, 'products') ? ' AND p.is_active = 1' : '';
    $stmt = $pdo->prepare('SELECT p.name, p.unit, p.price FROM products p JOIN product_providers pp ON pp.product_id = p.id WHERE p.id = ? AND pp.provider_id = ?' . $productActive);
    $items = [];
    $oldItems = [];
    if ($editing) {
        $oldStmt = $pdo->prepare('SELECT id, product_name, unit, unit_price FROM order_items WHERE order_id = ?');
        $oldStmt->execute([$data['id']]);
        foreach ($oldStmt->fetchAll() as $old) $oldItems[(int)$old['id']] = $old;
    }
    foreach ($data['items'] as $item) {
        $id = filter_var($item['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $qty = filter_var($item['qty'] ?? null, FILTER_VALIDATE_FLOAT);
        if (!$id || $qty === false || !is_finite($qty) || $qty < 0.01 || $qty > 99999999.99 || abs($qty - round($qty, 2)) > 0.000001) {
            jsonResponse(['error' => 'Producto o cantidad no válidos (máximo dos decimales).'], 400);
        }
        $stmt->execute([$id, $providerId]);
        $product = $stmt->fetch();
        if (!$product) jsonResponse(['error' => 'Hay productos inactivos o no asociados al proveedor.'], 409);
        // Zero is the old catalogue's default for an unknown price. Never invent a historical price.
        $price = isset($product['price']) && (float)$product['price'] > 0 ? $product['price'] : null;
        if ($editing && isset($item['line_id'])) {
            $lineId = (int)$item['line_id'];
            $old = $oldItems[$lineId] ?? null;
            if (!$old || $old['product_name'] !== $product['name'] || $old['unit'] !== $product['unit']) {
                jsonResponse(['error'=>'La línea histórica ya no coincide con el producto. Recarga la orden.'],409);
            }
            $price = $old['unit_price'];
            unset($oldItems[$lineId]);
        }
        $items[] = ['name' => $product['name'], 'qty' => $qty, 'unit' => $product['unit'], 'unit_price' => $price];
    }
    $data['provider'] = $provider['name'];
    $data['items'] = $items;
    return $data;
}

switch ($method) {
    case 'GET':
        $role = $user['role'];
        $user_name = $user['name'];

        if ($role === 'admin') {
            $stmtOrders = $pdo->query('SELECT id, ref, provider_name as provider, user_name as user, created_at as date FROM orders ORDER BY created_at DESC');
            $orders = $stmtOrders->fetchAll();
        } else {
            $stmtOrders = $pdo->prepare('SELECT id, ref, provider_name as provider, user_name as user, created_at as date FROM orders WHERE user_name = ? ORDER BY created_at DESC');
            $stmtOrders->execute([$user_name]);
            $orders = $stmtOrders->fetchAll();
        }
        
        if (count($orders) === 0) {
            jsonResponse([]);
        }

        $orderIds = array_column($orders, 'id');
        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));
        
        $priceField = $pricesAvailable ? 'unit_price' : 'NULL AS unit_price';
        $stmtItems = $pdo->prepare("SELECT id AS line_id, order_id, product_name as name, qty, unit, $priceField FROM order_items WHERE order_id IN ($placeholders) ORDER BY id");
        $stmtItems->execute($orderIds);
        $items = $stmtItems->fetchAll();

        $itemsByOrder = [];
        foreach($items as $item) {
            $orderId = $item['order_id'];
            if(!isset($itemsByOrder[$orderId])) {
                $itemsByOrder[$orderId] = [];
            }
            $itemsByOrder[$orderId][] = [
                'name' => $item['name'],
                'qty' => $item['qty'],
                'unit' => $item['unit'],
                'line_id' => $item['line_id'],
                'unit_price' => $item['unit_price']
            ];
        }

        foreach($orders as &$order) {
            $order['items'] = isset($itemsByOrder[$order['id']]) ? $itemsByOrder[$order['id']] : [];
        }

        jsonResponse($orders);
        break;

    case 'POST':
        // Guardar nueva orden
        if (!isset($data['provider_id'], $data['items'])) {
            jsonResponse(['error' => 'Datos de la orden incompletos'], 400);
        }

        if (!$pricesAvailable) jsonResponse(['error'=>'Falta habilitar el precio histórico de las órdenes en MySQL.'],409);
        $data = validateOrderCatalog($pdo, $data);
        try {
            $pdo->beginTransaction();

            // Insertar orden principal con un ref temporal
            $stmtOrder = $pdo->prepare('INSERT INTO orders (ref, provider_name, user_name) VALUES (?, ?, ?)');
            $stmtOrder->execute([
                'TMP-' . bin2hex(random_bytes(8)),
                $data['provider'],
                $user['name']
            ]);
            $orderId = $pdo->lastInsertId();

            // Actualizar la referencia ahora que tenemos el ID cronológico (Ej: ORD-0005)
            $newRef = 'ORD-' . str_pad($orderId, 4, '0', STR_PAD_LEFT);
            $stmtUpdateRef = $pdo->prepare('UPDATE orders SET ref = ? WHERE id = ?');
            $stmtUpdateRef->execute([$newRef, $orderId]);

            // Insertar items de la orden
            $stmtItem = $pdo->prepare('INSERT INTO order_items (order_id, product_name, qty, unit, unit_price) VALUES (?, ?, ?, ?, ?)');
            foreach($data['items'] as $item) {
                $stmtItem->execute([
                    $orderId,
                    $item['name'],
                    $item['qty'],
                    $item['unit'],
                    $item['unit_price']
                ]);
            }

            $pdo->commit();
            jsonResponse(['success' => true, 'id' => $orderId, 'ref' => $newRef, 'items' => $data['items']], 201);
        } catch (\PDOException $e) {
            $pdo->rollBack();
            jsonResponse(['error' => 'Error al guardar la orden: ' . $e->getMessage()], 500);
        }
        break;

    case 'PUT':
        // Actualizar una orden existente
        if (!isset($data['id'], $data['provider_id'], $data['items'])) {
            jsonResponse(['error' => 'Datos incompletos para actualizar'], 400);
        }
        
        if (!$pricesAvailable) jsonResponse(['error'=>'Falta habilitar el precio histórico de las órdenes en MySQL.'],409);
        $data = validateOrderCatalog($pdo, $data, true);
        $existing = $pdo->prepare('SELECT id FROM orders WHERE id = ?');
        $existing->execute([$data['id']]);
        if (!$existing->fetch()) jsonResponse(['error' => 'La orden no existe.'], 404);
        try {
            $pdo->beginTransaction();

            $stmtOrder = $pdo->prepare('UPDATE orders SET provider_name = ? WHERE id = ?');
            $stmtOrder->execute([$data['provider'], $data['id']]);

            $stmtDel = $pdo->prepare('DELETE FROM order_items WHERE order_id = ?');
            $stmtDel->execute([$data['id']]);

            $stmtItem = $pdo->prepare('INSERT INTO order_items (order_id, product_name, qty, unit, unit_price) VALUES (?, ?, ?, ?, ?)');
            foreach($data['items'] as $item) {
                $stmtItem->execute([
                    $data['id'],
                    $item['name'],
                    $item['qty'],
                    $item['unit'],
                    $item['unit_price']
                ]);
            }

            $pdo->commit();
            jsonResponse(['success' => true]);
        } catch (\PDOException $e) {
            $pdo->rollBack();
            jsonResponse(['error' => 'Error al actualizar orden: ' . $e->getMessage()], 500);
        }
        break;

    case 'DELETE':
        // Eliminar orden
        if (!isset($data['id'])) {
             jsonResponse(['error' => 'ID requerido'], 400);
        }
        $stmt = $pdo->prepare('DELETE FROM orders WHERE id = ?');
        $stmt->execute([$data['id']]);
        jsonResponse(['success' => true]);
        break;

    default:
        jsonResponse(['error' => 'Método no soportado'], 405);
}
?>