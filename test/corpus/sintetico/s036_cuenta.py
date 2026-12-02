# Ejercicio 36: Movimientos de una cuenta

saldo = 0
movimientos = [("extraccion", 50), ("extraccion", 1500), ("deposito", 50)]
for tipo, monto in movimientos:
    if tipo == "deposito":
        saldo = saldo + monto
    elif monto > saldo:
        print(f"Fondos insuficientes para extraer {monto}")
    else:
        saldo = saldo - monto
print(f"Saldo final: {saldo}")
