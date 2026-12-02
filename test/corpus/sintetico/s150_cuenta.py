# Ejercicio 150: Movimientos de una cuenta

saldo = 100
movimientos = [('extraccion', 1500), ('deposito', 500), ('deposito', 1500), ('deposito', 50), ('deposito', 50)]
for tipo, monto in movimientos:
    if tipo == 'deposito':
        saldo += monto
    elif monto > saldo:
        print('Fondos insuficientes para extraer ' + str(monto))
    else:
        saldo -= monto
print('Saldo final: ' + str(saldo))
