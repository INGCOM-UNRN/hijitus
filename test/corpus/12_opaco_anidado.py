def procesa(datos):
    resultado = []
    for d in datos:
        try:
            resultado.append(int(d))
        except ValueError:
            texto = """no
convertible"""
            print(texto)
    with open("x") as f:
        pass
    return resultado


global_valor = 3
