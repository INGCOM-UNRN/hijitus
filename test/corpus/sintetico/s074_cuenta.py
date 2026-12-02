# Ejercicio 74: Movimientos de una cuenta

saldo = 100
movimientos = [('extraccion', 1500), ('extraccion', 200), ('deposito', 50)]
for tipo, monto in movimientos:
    if tipo == 'deposito':
        saldo = saldo + monto
    elif monto > saldo:
        print('Fondos insuficientes para extraer ' + str(monto))
    else:
        saldo = saldo - monto
print('Saldo final: ' + str(saldo))
